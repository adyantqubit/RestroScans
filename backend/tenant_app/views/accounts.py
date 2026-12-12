"""Cash-basis restaurant books.

Money in is what came into the restaurant: settled bills, plus receipts entered on this
screen (a reservation, catering, or anything else that was not an order).
Expenses and salary are money actually paid. GST collected on orders is
taken out of sales before profit. Advances are cash paid and are not
counted again inside the later net salary payment.
"""

from datetime import date
from decimal import Decimal, InvalidOperation

from django.db.models import Sum
from django.utils import timezone
from rest_framework.response import Response
from rest_framework.views import APIView

from tenant_app.models import AccountReceipt, Order, RestaurantExpense, StaffSalaryAdvance, StaffSalaryPayment
from tenant_app.views.workforce import owner, parse_date

SETTLED = ('Paid', 'Completed')
ZERO = Decimal('0.00')
MODES = ('Cash', 'UPI', 'Bank', 'Card', 'Cheque', 'Other')
MAX_AMOUNT = Decimal('999999999.99')


def money(value):
    return Decimal(str(value or 0)).quantize(Decimal('0.01'))


def as_number(value):
    return float(money(value))


def is_cash(mode):
    return str(mode or '').strip().lower() in ('', 'cash')


def _text(value, limit, label):
    text = str(value or '').strip()
    if len(text) > limit:
        raise ValueError(f'{label} is too long')
    return text


def clean_receipt(data, today):
    """Validate one money-in entry. Raises ValueError with a message for the user."""
    try:
        received_on = parse_date(str(data.get('date') or ''))
    except ValueError:
        raise ValueError('Date must be YYYY-MM-DD')
    if received_on > today:
        raise ValueError('Receipt date cannot be in the future')
    source = _text(data.get('source'), 80, 'Source')
    particular = _text(data.get('particular'), 180, 'Details')
    if not source:
        raise ValueError('Say where this money came from')
    if not particular:
        raise ValueError('Say what this money was for')
    mode = str(data.get('payment_mode') or 'Cash').strip()
    if mode not in MODES:
        raise ValueError('Choose cash, UPI, bank, card, cheque, or other')
    reference = _text(data.get('reference'), 120, 'Reference')
    if mode == 'Cheque' and not reference:
        raise ValueError('Enter the cheque number in Reference')
    try:
        amount = Decimal(str(data.get('amount')).strip())
    except (InvalidOperation, AttributeError):
        raise ValueError('Amount must be a number')
    if amount != amount.quantize(Decimal('0.01')):
        raise ValueError('Amount can have at most two decimal places')
    if amount <= 0:
        raise ValueError('Amount must be greater than zero')
    if amount > MAX_AMOUNT:
        raise ValueError('Amount is too large')
    return {
        'received_on': received_on,
        'source': source,
        'particular': particular,
        'amount': amount,
        'payment_mode': mode,
        'reference': reference,
        'remark': _text(data.get('remark'), 500, 'Remark'),
    }


def profit_figures(order_sales, other_receipts, gst, direct, indirect, salary):
    order_sales = money(order_sales)
    other_receipts = money(other_receipts)
    gst = money(gst)
    direct = money(direct)
    indirect = money(indirect)
    salary = money(salary)
    sales = order_sales + other_receipts
    net_sales = sales - gst
    gross_profit = net_sales - direct
    return {
        'order_sales': order_sales,
        'other_receipts': other_receipts,
        'sales': sales,
        'gst_collected': gst,
        'net_sales': net_sales,
        'direct_expenses': direct,
        'indirect_expenses': indirect,
        'expenses': direct + indirect,
        'salaries': salary,
        'gross_profit': gross_profit,
        'profit': gross_profit - indirect - salary,
    }


def _bucket():
    return {'cash': ZERO, 'bank': ZERO}


def _add(bucket, mode, amount):
    bucket['cash' if is_cash(mode) else 'bank'] += money(amount)


def _receipt_row(row):
    return {
        'id': row.pk,
        'date': row.received_on.isoformat(),
        'source': row.source,
        'particular': row.particular,
        'amount': as_number(row.amount),
        'payment_mode': row.payment_mode,
        'reference': row.reference,
    }


class AccountsAPI(APIView):
    def get(self, request):
        if not owner(request):
            return Response({'error': 'Owner access required'}, status=403)
        today = timezone.localdate()
        start_text = request.query_params.get('start') or date(today.year, today.month, 1).isoformat()
        end_text = request.query_params.get('end') or today.isoformat()
        try:
            start, end = parse_date(start_text), parse_date(end_text)
        except ValueError:
            return Response({'error': 'Dates must be YYYY-MM-DD'}, status=400)
        if end < start:
            return Response({'error': 'End date must not precede start date'}, status=400)
        if (end - start).days > 366:
            return Response({'error': 'Choose a range of one year or less'}, status=400)

        opening = _movement(before=start)
        period = _movement(start=start, end=end)
        cash_in = period['orders']['cash'] + period['receipts']['cash']
        cash_out = period['expenses']['cash'] + period['salary']['cash'] + period['advances']
        bank_in = period['orders']['bank'] + period['receipts']['bank']
        bank_out = period['expenses']['bank'] + period['salary']['bank']
        opening_cash = (
            opening['orders']['cash'] + opening['receipts']['cash']
            - opening['expenses']['cash'] - opening['salary']['cash'] - opening['advances']
        )
        opening_bank = (
            opening['orders']['bank'] + opening['receipts']['bank']
            - opening['expenses']['bank'] - opening['salary']['bank']
        )
        closing_cash = opening_cash + cash_in - cash_out
        closing_bank = opening_bank + bank_in - bank_out

        figures = profit_figures(
            period['orders']['cash'] + period['orders']['bank'],
            period['receipts']['cash'] + period['receipts']['bank'],
            period['gst'],
            period['direct'],
            period['indirect'],
            period['salary']['cash'] + period['salary']['bank'] + period['advances'],
        )

        balance = opening_cash + opening_bank
        ledger = [{
            'date': start.isoformat(),
            'particular': 'Opening balance',
            'account': 'Balance',
            'mode': '',
            'debit': 0,
            'credit': 0,
            'balance': as_number(balance),
        }]
        lines = sorted(period['lines'], key=lambda row: (row['date'], row['account'], row['particular']))
        for line in lines:
            amount = line['amount']
            if line['direction'] == 'in':
                balance += amount
                debit, credit = ZERO, amount
            else:
                balance -= amount
                debit, credit = amount, ZERO
            ledger.append({
                'date': line['date'],
                'particular': line['particular'],
                'account': line['account'],
                'mode': 'Cash' if line['cash'] else 'Bank / UPI',
                'debit': as_number(debit),
                'credit': as_number(credit),
                'balance': as_number(balance),
            })
        ledger.append({
            'date': end.isoformat(),
            'particular': 'Closing balance',
            'account': 'Balance',
            'mode': '',
            'debit': 0,
            'credit': 0,
            'balance': as_number(balance),
        })

        return Response({
            'start': start.isoformat(),
            'end': end.isoformat(),
            **{key: as_number(value) for key, value in figures.items()},
            'balances': {
                'cash': {
                    'opening': as_number(opening_cash),
                    'received': as_number(cash_in),
                    'paid': as_number(cash_out),
                    'closing': as_number(closing_cash),
                },
                'bank': {
                    'opening': as_number(opening_bank),
                    'received': as_number(bank_in),
                    'paid': as_number(bank_out),
                    'closing': as_number(closing_bank),
                },
                'total_closing': as_number(closing_cash + closing_bank),
            },
            'expense_heads': [
                {'name': name, 'amount': as_number(amount)}
                for name, amount in sorted(period['heads'].items())
            ],
            'receipts': period['receipt_rows'],
            'ledger': ledger,
            'ledger_movements': _ledger_movements(opening['lines'], period['lines']),
            'pending_orders': _pending_orders(end),
        })

    def post(self, request):
        if not owner(request):
            return Response({'error': 'Owner access required'}, status=403)
        try:
            cleaned = clean_receipt(request.data, timezone.localdate())
        except ValueError as exc:
            return Response({'error': str(exc)}, status=400)
        row = AccountReceipt.objects.create(**cleaned)
        return Response(_receipt_row(row), status=201)

    def delete(self, request):
        if not owner(request):
            return Response({'error': 'Owner access required'}, status=403)
        try:
            receipt_id = int(request.query_params.get('id') or 0)
        except (TypeError, ValueError):
            return Response({'error': 'Choose a receipt to remove'}, status=400)
        deleted, _ = AccountReceipt.objects.filter(pk=receipt_id).delete()
        if not deleted:
            return Response({'error': 'That receipt is not in the books'}, status=404)
        return Response({'deleted': receipt_id})


def _movement(start=None, end=None, before=None):
    orders = Order.objects.select_related("customer_id").filter(payment_status__in=SETTLED).exclude(order_status='Cancelled')
    receipts = AccountReceipt.objects.all()
    expenses = RestaurantExpense.objects.select_related('category')
    salaries = StaffSalaryPayment.objects.select_related('payroll__employee')
    advances = StaffSalaryAdvance.objects.select_related('employee')
    if before is not None:
        orders = orders.filter(date__date__lt=before)
        receipts = receipts.filter(received_on__lt=before)
        expenses = expenses.filter(expense_date__lt=before)
        salaries = salaries.filter(payment_date__lt=before)
        advances = advances.filter(date__lt=before)
    else:
        orders = orders.filter(date__date__gte=start, date__date__lte=end)
        receipts = receipts.filter(received_on__gte=start, received_on__lte=end)
        expenses = expenses.filter(expense_date__gte=start, expense_date__lte=end)
        salaries = salaries.filter(payment_date__gte=start, payment_date__lte=end)
        advances = advances.filter(date__gte=start, date__lte=end)

    order_modes, receipt_modes = _bucket(), _bucket()
    expense_modes, salary_modes = _bucket(), _bucket()
    gst = direct = indirect = advance_total = ZERO
    heads = {}
    lines = []
    receipt_rows = []
    if before is None:
        gst_row = orders.aggregate(cgst=Sum('cgst'), sgst=Sum('sgst'))
        gst = money(gst_row['cgst']) + money(gst_row['sgst'])
    for order in orders.iterator():
        amount = money(order.final_amount)
        _add(order_modes, order.payment_mode, amount)
        lines.append({
            'date': order.date.date().isoformat(),
            'particular': order.order_id,
            'account': 'Money in',
            'cash': is_cash(order.payment_mode),
            'mode': order.payment_mode or 'Cash', 'kind': 'order', 'party': str(order.customer_id_id), 'party_label': f'{order.customer_id.name or order.customer_name or "Customer"} ({order.customer_id.contact_number})',
            'amount': amount,
            'direction': 'in',
        })
    for receipt in receipts.iterator():
        amount = money(receipt.amount)
        _add(receipt_modes, receipt.payment_mode, amount)
        if before is None:
            receipt_rows.append(_receipt_row(receipt))
        lines.append({
            'date': receipt.received_on.isoformat(),
            'particular': f'{receipt.source}: {receipt.particular}',
            'account': 'Money in',
            'cash': is_cash(receipt.payment_mode),
            'mode': receipt.payment_mode or 'Cash', 'kind': 'receipt', 'party': '',
            'amount': amount,
            'direction': 'in',
        })
    for expense in expenses.iterator():
        amount = money(expense.amount)
        _add(expense_modes, expense.payment_type, amount)
        if expense.expense_nature == 'Indirect':
            indirect += amount
        else:
            direct += amount
        if before is None:
            head = expense.category.name if expense.category_id else 'Expense'
            heads[head] = heads.get(head, ZERO) + amount
        lines.append({
            'date': expense.expense_date.isoformat(),
            'particular': expense.name,
            'account': 'Indirect expense' if expense.expense_nature == 'Indirect' else 'Direct expense',
            'cash': is_cash(expense.payment_type),
            'mode': expense.payment_type or 'Cash', 'kind': 'expense', 'party': expense.party_name.strip().casefold(), 'party_label': expense.party_name.strip(),
            'amount': amount,
            'direction': 'out',
        })
    for payment in salaries.iterator():
        amount = money(payment.amount)
        _add(salary_modes, payment.payment_mode, amount)
        lines.append({
            'date': payment.payment_date.isoformat(),
            'particular': payment.payroll.employee.name,
            'account': 'Salary',
            'cash': is_cash(payment.payment_mode),
            'mode': payment.payment_mode or 'Cash', 'kind': 'salary', 'party': str(payment.payroll.employee_id), 'party_label': payment.payroll.employee.name,
            'amount': amount,
            'direction': 'out',
        })
    for advance in advances.iterator():
        amount = money(advance.amount)
        advance_total += amount
        lines.append({
            'date': advance.date.isoformat(),
            'particular': advance.employee.name,
            'account': 'Salary advance',
            'cash': True,
            'mode': 'Cash (assumed)', 'kind': 'advance', 'party': str(advance.employee_id), 'party_label': advance.employee.name,
            'amount': amount,
            'direction': 'out',
        })
    return {
        'orders': order_modes,
        'receipts': receipt_modes,
        'expenses': expense_modes,
        'salary': salary_modes,
        'advances': advance_total,
        'gst': gst,
        'direct': direct,
        'indirect': indirect,
        'heads': heads,
        'lines': lines,
        'receipt_rows': receipt_rows,
    }


def _ledger_movements(opening, period):
    # Aggregate historical movements by the same dimensions used by ledger filters.
    grouped = {}
    for row in opening:
        key = (row['kind'], row.get('party', ''), row['mode'], row['account'], row['direction'])
        if key not in grouped:
            grouped[key] = {**row, 'amount': ZERO}
        grouped[key]['amount'] += row['amount']
    def serialize(row):
        return {**row, 'amount': as_number(row['amount'])}
    return {'opening': [serialize(row) for row in grouped.values()],
            'period': [serialize(row) for row in sorted(period, key=lambda r: (r['date'], r['account'], r['particular']))]}


def _pending_orders(end):
    # Pending orders are not necessarily agreed credit sales. Never include them in cash books.
    orders = Order.objects.select_related('customer_id').filter(payment_status='Pending', date__date__lte=end).exclude(order_status='Cancelled')
    return [{'date': timezone.localtime(o.date).date().isoformat(), 'particular': o.order_id,
             'party': str(o.customer_id_id), 'party_label': f'{o.customer_id.name or o.customer_name or "Customer"} ({o.customer_id.contact_number})',
             'amount': as_number(o.final_amount), 'status': o.order_status} for o in orders.order_by('date', 'pk')]

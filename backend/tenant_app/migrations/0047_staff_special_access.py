from django.db import migrations, models


def grant_existing_managers(apps, schema_editor):
    StaffEmployee = apps.get_model('tenant_app', 'StaffEmployee')
    StaffEmployee.objects.filter(
        role__iregex=r'^(manager|assistant manager|supervisor)$'
    ).update(can_send_announcements=True)


class Migration(migrations.Migration):

    dependencies = [
        ('tenant_app', '0046_setting_bill_paper'),
    ]

    operations = [
        migrations.AddField(
            model_name='staffemployee',
            name='can_adjust_complaints',
            field=models.BooleanField(default=False),
        ),
        migrations.AddField(
            model_name='staffemployee',
            name='can_correct_attendance',
            field=models.BooleanField(default=False),
        ),
        migrations.AddField(
            model_name='staffemployee',
            name='can_edit_expenses',
            field=models.BooleanField(default=False),
        ),
        migrations.AddField(
            model_name='staffemployee',
            name='can_issue_cash',
            field=models.BooleanField(default=False),
        ),
        migrations.AddField(
            model_name='staffemployee',
            name='can_send_announcements',
            field=models.BooleanField(default=False),
        ),
        migrations.AddField(
            model_name='staffemployee',
            name='can_verify_payments',
            field=models.BooleanField(default=False),
        ),
        migrations.RunPython(grant_existing_managers, migrations.RunPython.noop),
    ]

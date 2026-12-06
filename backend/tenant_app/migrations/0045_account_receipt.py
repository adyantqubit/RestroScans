from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('tenant_app', '0044_customer_broadcast'),
    ]

    operations = [
        migrations.CreateModel(
            name='AccountReceipt',
            fields=[
                ('id', models.AutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('received_on', models.DateField()),
                ('source', models.CharField(max_length=80)),
                ('particular', models.CharField(max_length=180)),
                ('amount', models.DecimalField(decimal_places=2, max_digits=12)),
                ('payment_mode', models.CharField(default='Cash', max_length=20)),
                ('reference', models.CharField(blank=True, default='', max_length=120)),
                ('remark', models.CharField(blank=True, default='', max_length=500)),
                ('created_at', models.DateTimeField(auto_now_add=True)),
            ],
            options={
                'ordering': ['-received_on', '-id'],
            },
        ),
        migrations.AddIndex(
            model_name='accountreceipt',
            index=models.Index(fields=['received_on'], name='account_receipt_date_idx'),
        ),
    ]

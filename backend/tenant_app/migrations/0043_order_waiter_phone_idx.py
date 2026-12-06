from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('tenant_app', '0042_cashexpenselink_deducted_amount'),
    ]

    operations = [
        migrations.AddIndex(
            model_name='order',
            index=models.Index(fields=['waiter_contact_number'], name='order_waiter_phone_idx'),
        ),
    ]

from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('admin_app', '0011_default_app_themes'),
    ]

    operations = [
        migrations.AddField(
            model_name='tenant',
            name='subscription_status',
            field=models.CharField(
                choices=[('trial', 'Trial'), ('active', 'Active'), ('expired', 'Expired')],
                default='active',
                help_text='Trial and Active work until the end date. Expired, or a past end date, blocks this restaurant only.',
                max_length=20,
            ),
        ),
        migrations.AddField(
            model_name='tenant',
            name='subscription_ends_on',
            field=models.DateField(
                blank=True,
                help_text='Blank means this restaurant does not expire. A past date blocks login and the APIs.',
                null=True,
            ),
        ),
    ]

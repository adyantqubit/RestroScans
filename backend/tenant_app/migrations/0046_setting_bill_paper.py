from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('tenant_app', '0045_account_receipt'),
    ]

    operations = [
        migrations.AddField(
            model_name='setting',
            name='bill_paper',
            field=models.CharField(
                choices=[('80mm', '80 mm thermal roll'), ('a4', 'Wider page (A4)')],
                default='80mm',
                max_length=8,
                verbose_name='Invoice paper',
            ),
        ),
    ]

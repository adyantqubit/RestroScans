from django.db import migrations, models

import admin_app.plan_catalog as catalog


def add_offer_banner(apps, schema_editor):
    """Turn on offer banners for every plan. Starter includes them, and the higher plans include Starter."""
    PlanFeature = apps.get_model('admin_app', 'PlanFeature')
    if not PlanFeature.objects.exists():
        return
    for plan, _features in catalog.PLANS:
        PlanFeature.objects.get_or_create(plan=plan, feature='offer')
    from django.core.cache import cache
    cache.delete_many(['plan-defaults:%s' % name for name, _label in catalog.PLAN_CHOICES])


class Migration(migrations.Migration):

    dependencies = [
        ('admin_app', '0013_sync_model_state'),
    ]

    operations = [
        migrations.AlterField(
            model_name='planfeature',
            name='feature',
            field=models.CharField(choices=catalog.FEATURE_CHOICES, max_length=50),
        ),
        migrations.AlterField(
            model_name='tenantextrafeature',
            name='feature',
            field=models.CharField(choices=catalog.FEATURE_CHOICES, max_length=50),
        ),
        migrations.RunPython(add_offer_banner, migrations.RunPython.noop),
    ]

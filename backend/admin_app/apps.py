from django.apps import AppConfig


class AdminAppConfig(AppConfig):
    default_auto_field = 'django.db.models.BigAutoField'
    name = 'admin_app'

    def ready(self):
        from django.core.cache import cache
        from django.db.models.signals import post_save

        from admin_app.models import RestaurantRequest

        def forget_owner_active(sender, instance, **kwargs):
            cache.delete('owner-active:%s' % instance.pk)

        post_save.connect(forget_owner_active, sender=RestaurantRequest, dispatch_uid='forget-owner-active')

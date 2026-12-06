from .views.invoice_share import shared_invoice
from .views.item_complaints import ItemComplaintAPI
from .views.waiter_tracking import WaiterTrackingAPI




from .views.login_background import LoginBackgroundAPI
from .views.staff_order_actions import StaffOrderActions
from .views.staff_tables import StaffTableDashboardAPI
from .views.report_analytics import ReportAnalyticsAPI
from .views.owner_dashboard import OwnerDashboardAPI

from django.urls import path
from .views.settings import *
from .views.catalog import *
from .views.orders import *
from .views.payments import *
from .views.reports import *
from .views.customers import *
from .views.reservations import *
from .views.reviews import *
from .views.notifications import *
from .views.waiter import *
from .views.otp import SendOtpAPI, VerifyOtpAPI
from .views.events import OrderEventsAPI, WsTicketAPI
from .views.sse import order_event_stream
from .views.dining import DiningTableAPI, DiningTablePageAPI, RestaurantFloorAPI, PublicTableResolveAPI, PublicTableLocationAPI
from .views.expenses import ExpenseCategoriesAPI, ExpenseSubTypesAPI, ExpensesAPI, ExpenseDetailAPI, ExpenseStaffAPI, ExpensePayrollSyncAPI
from .views.payments import CustomerManualPaymentAPIView, CustomerAmountQRAPIView

from .views.workforce import (
    WorkforceEmployees,
    WorkforceEmployeeDetail,
    WorkforceEmployeeDocuments,
    WorkforceEmployeeDocumentView,
    WorkforceAttendance,
    WorkforceLeaves,
    WorkforceLeaveDecision,
    WorkforceSettings,
    WorkforcePayroll,
    WorkforceStaffProfile,
    WorkforceStaffOperations,
)

from .views.manual_payment import RestaurantUPISettingsAPI, ManualPaymentVerificationAPI

from tenant_app.views.cash_handover import CashHandoverAPI

from .views.announcements import StaffAnnouncementAPI, StaffLiveTicketAPI
from .views.accounts import AccountsAPI
from .views.customer_broadcast import CustomerBroadcastAPI

urlpatterns = [
    path("item-complaint/", ItemComplaintAPI.as_view()),
    path("staff-announcements/", StaffAnnouncementAPI.as_view()),
    path("staff-announcements/<int:pk>/", StaffAnnouncementAPI.as_view()),
    path("customer-broadcast/", CustomerBroadcastAPI.as_view()),
    path("accounts/", AccountsAPI.as_view()),
    path("staff-live-ticket/", StaffLiveTicketAPI.as_view()),
    path("invoice/share/<str:token>/", shared_invoice, name="shared-invoice"),
    path('cash-handover/', CashHandoverAPI.as_view()),
    path("login-background/", LoginBackgroundAPI.as_view()),
    path('workforce/staff-tables/', StaffTableDashboardAPI.as_view()),
    path('workforce/staff-order-actions/', StaffOrderActions.as_view()),
    path('reports/analytics/', ReportAnalyticsAPI.as_view()),
    path("manual-payment/upi-settings/", RestaurantUPISettingsAPI.as_view()),
    path("manual-payment/verify/", ManualPaymentVerificationAPI.as_view()),
    path('owner-dashboard/', OwnerDashboardAPI.as_view()),
    path('waiter-tracking/', WaiterTrackingAPI.as_view()),
    path('expenses/categories/', ExpenseCategoriesAPI.as_view()),
    path('expenses/subtypes/', ExpenseSubTypesAPI.as_view()),
    path('expenses/staff/', ExpenseStaffAPI.as_view()),
    path('expenses/payroll-sync/', ExpensePayrollSyncAPI.as_view()),
    path('expenses/', ExpensesAPI.as_view()),
    path('expenses/<int:pk>/', ExpenseDetailAPI.as_view()),
    path('workforce/employees/', WorkforceEmployees.as_view()),
    path('workforce/employees/<int:pk>/', WorkforceEmployeeDetail.as_view()),
    path('workforce/employees/<int:pk>/documents/', WorkforceEmployeeDocuments.as_view()),
    path('workforce/employees/<int:pk>/documents/<str:kind>/', WorkforceEmployeeDocumentView.as_view()),
    path('workforce/attendance/', WorkforceAttendance.as_view()),
    path('workforce/leaves/', WorkforceLeaves.as_view()),
    path('workforce/leaves/<int:pk>/decision/', WorkforceLeaveDecision.as_view()),
    path('workforce/settings/', WorkforceSettings.as_view()),
    path('workforce/payroll/', WorkforcePayroll.as_view()),
    path('workforce/staff-profile/', WorkforceStaffProfile.as_view()),
    path('workforce/staff-operations/', WorkforceStaffOperations.as_view()),
    path('menu-list/', MenuAPIView.as_view()),
    path('menu-list/<int:pk>/', MenuAPIView.as_view()),
    path('tenant-details/', TenantAPIView.as_view()),
    path('plan-features/', PlanFeaturesAPIView.as_view()),
    path('offer-details/', OfferAPIView.as_view()),
    path('offer-details/<int:pk>/', OfferAPIView.as_view()),
    path('offer-items-details/', OfferItemsAPIView.as_view()),
    path('offer-items-details/<int:pk>/', OfferItemsAPIView.as_view()),
    path('footer-description/', FooterandDescriptionAPIView.as_view()),
    path('setting-changes/color/', SettingAPIView.as_view()),
    path('category/<int:pk>/', CategoryAPIView.as_view()),
    path('category/', CategoryAPIView.as_view()),
    path('item/', ItemAPIView.as_view()),
    path('item/<int:pk>/', ItemAPIView.as_view()),
    path('all-menus/', getAllMenusAPI.as_view()),
    path('customer-details/', PostCustomerDetailsAPIView.as_view()),
    path('update-orders/', updateOrdersAPIView.as_view()),
    path('update-rating-review/', updateRatingAndReviewAPIView.as_view()),
    path('all-orders/', getOrdersAPI.as_view()),
    path('order-items/<int:pk>/', getOrderItemsAPI.as_view()),
    path('app-theme/', AppThemeAPI.as_view()),
    path('get-scanner/', getPaymentMethodAPIView.as_view()),
    path('update-payment-mode/', updatePaymentModeAPIView.as_view()),
    path('check-payment-status/', CheckPaymentStatusAPIView.as_view()),
    path('dashboard-data/', DashboardAPI.as_view()),
    path('order-payment-status/<str:orderID>/', UpdateOrderPaymentStatus.as_view()),
    path('store-fcm-token/', FcmNotificationAPI.as_view()),
    path('all-customers/', getCustomerList.as_view()),
    path('admin/tenant_app/order/<int:pk>/generate-pdf/', generate_pdf_view, name='order_generate_bill'),
    path('admin/tenant_app/order/<int:pk>/generate-kot-pdf/', generate_pdf_kot_view, name='order_kot_generate_bill'),
    path('admin/tenant_app/order_report/<report_period>', order_report, name='order_report'),
    path('admin/tenant_app/item_report/<report_period>', item_report, name='item_report'),
    path('order-item-status/<str:orderID>/', UpdateItemStatus.as_view()),
    path('order-item-update/<str:orderID>/', UpdateItemStatus.as_view()),
    path('all-order-status-update/', UpdateAllOrderStatus.as_view()),
    path('check-order-confirm/', CheckOrderConfirmAPIView.as_view()),
    path('delete_order_items/', DeleteOrderItemsAPIView.as_view()),
    path('update_order_items/', PostUpdateOrderItemsAPIView.as_view()),
    path('get_order_items_and_order/', GetOrderItemsAndOrderAPIView.as_view()),
    path('add_order_items/', AddOrderItemsAPIView.as_view()),
    path('post_reservations/', PostReservationAPIView.as_view()),
    path('revenue-order-report/', RevenueOrderReport.as_view()),
    path('total-revenue-details/', GetTotalRevenueDetails.as_view()),
    path('social-links/', SocialLinksAPIView.as_view()),
    path('social-links-page/', SocialLinksPageAPI.as_view()),
    path('social-links/<int:id>', SocialLinksAPIView.as_view()),
    path('all-order-report-query/', OrderFilterAPIView.as_view()),
    path('all-order-item-report-query/', OrderItemFilterAPIView.as_view()),
    path('customers-count/', CustomerAPI.as_view()),
    path('customer-list/', CustomerAPI.as_view()),
    path('get_reservations_list/', GetReservationsAPIView.as_view()),
    path('get_billing_data/', GetBillingDataAPIView.as_view()),
    path('update-reservation/', UpdateReservationAPI.as_view()),
    path('menu-count/', MenuAPI.as_view()),
    path('menu-list-v2/', MenuAPI.as_view()),
    path('menu-details/<int:menuId>', MenuDetailsAPI.as_view()),
    path('menu-details/', MenuDetailsAPI.as_view()),
    path('category-count/', CategoryAPI.as_view()),
    path('category-list-v2/', CategoryAPI.as_view()),
    path('category-details/<int:categoryId>', CategoryDetailsAPI.as_view()),
    path('category-details/', CategoryDetailsAPI.as_view()),
    path('get-menus/', GetMenusAPI.as_view()),
    path('item-count/', ItemAPI.as_view()),
    path('item-list-v2/', ItemAPI.as_view()),
    path('item-details/<int:itemId>', ItemDetailsAPI.as_view()),
    path('item-details/', ItemDetailsAPI.as_view()),
    path('get-categories/', GetCategoryAPI.as_view()),
    path('rating-review/', RatingReviewAPI.as_view()),
    path('order-count/', OrderAPI.as_view()),
    path('order-list-v2/', OrderAPI.as_view()),
    path('order-details/', OrderDetailAPIView.as_view()),
    path('order-details/<int:id>', OrderDetailAPIView.as_view()),
    path('order-item-details/', GetAllOrderItemAPI.as_view()),
    path('order-item-list-v2/', GetAllOrderItemAPI.as_view()),
    path('order-item-data/', OrderItemDetailAPIView.as_view()),
    path('order-item-data/<int:id>', OrderItemDetailAPIView.as_view()),
    path('order-item-show/', GetAllOrderItemDetailsAPI.as_view()),
    path('restaurant-rating-count/', RestaurantRatingAPI.as_view()),
    path('restaurant-rating-list/', RestaurantRatingAPI.as_view()),
    path('update-order-status/', UpdateOrderStatus.as_view()),
    path('update-payment-status/', UpdatePaymentStatus.as_view()),
    path('offer-banner-count/', OfferBannerAPI.as_view()),
    path('offer-banner-list/', OfferBannerAPI.as_view()),
    path('offer-item-count/', OfferBannerItemAPI.as_view()),
    path('offer-item-list/', OfferBannerItemAPI.as_view()),
    path('offer-item-details/<int:offerItemId>', BannerItemAPIView.as_view()),
    path('offer-item-save/', BannerItemAPIView.as_view()),
    path('offer-banner-details/<int:offerId>', BannerOfferAPIView.as_view()),
    path('offer-banner-save/', BannerOfferAPIView.as_view()),
    path('waiter-list/', WaiterAPI.as_view()),
    path('waiter-page/', WaiterPageAPI.as_view()),
    path('waiter-login/', WaiterAuthenticateAPI.as_view()),
    path('get-customer-report/', CustomerReportAPI.as_view()),
    path('waiter-dashboard/<str:waiterId>/', WaiterDashboardAPI.as_view()),
    path('menu-category-item-offer/<int:offerItemId>', MenuCategoryItemAPIView.as_view()),
    path('get-payment-mode/<int:id>', PaymentModeAPIView.as_view()),
    path('check-table-number/<table_number>', checkTableNumberApi.as_view()),
    path('otp/send/', SendOtpAPI.as_view()),
    path('otp/verify/', VerifyOtpAPI.as_view()),
    path('order-events/', OrderEventsAPI.as_view()),
    path('order-events/ws-ticket/', WsTicketAPI.as_view()),
    path('order-events/stream/', order_event_stream),
    path('restaurant-floors/', RestaurantFloorAPI.as_view()),
    path('restaurant-floors/<int:pk>/', RestaurantFloorAPI.as_view()),
    path('public-table/table/<int:table_number>/', PublicTableLocationAPI.as_view()),
    path('public-table/floor/<int:floor_number>/table/<int:table_number>/', PublicTableLocationAPI.as_view()),
    path('public-table/<int:pk>/', PublicTableResolveAPI.as_view()),
    path('dining-tables/', DiningTableAPI.as_view()),
    path('dining-tables-page/', DiningTablePageAPI.as_view()),
    path('dining-tables/<int:pk>/', DiningTableAPI.as_view()),
    path('customer-manual-payment/', CustomerManualPaymentAPIView.as_view()),
    path('customer-amount-qr/', CustomerAmountQRAPIView.as_view()),

]

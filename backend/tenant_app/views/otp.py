from rest_framework.views import APIView

from common.responses import api_response
from ..services.otp_service import verify_firebase_order


class SendOtpAPI(APIView):
    def post(self, request, tenant):
        return api_response(False, 'The order code is sent by phone sign-in.', status_code=400)


class VerifyOtpAPI(APIView):
    def post(self, request, tenant):
        phone = request.data.get('contact_number') or request.data.get('phone')
        id_token = request.data.get('id_token') or ''
        ok, message, token = verify_firebase_order(phone, id_token, tenant)
        if not ok:
            return api_response(False, message, status_code=400)
        return api_response(True, message, {'order_token': token})

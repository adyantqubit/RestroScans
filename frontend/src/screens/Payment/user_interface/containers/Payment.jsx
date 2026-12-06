import React, { useContext, useEffect, useRef, useState } from "react";
import { Radio, Space, Modal, message, Alert, Spin } from "antd";
import { GlobalContext } from "../../../../context/Context";
import "../style/Payment.css";
import {
  getManualPaymentApi,
  submitManualPaymentApi,
} from "../../services/paymentService";
import { useNavigate } from "react-router-dom";
import Scanner from "../components/Scan";
import { assetUrl } from "../../../../config/config";
import cashPayment from "../../../../images/cashPayment.png";
import scan from "../../../../images/scan.png";
import { usePaymentState } from "../../usestate/paymentState";
import { hasFeature } from "../../../../plans";

const isVerified = (data) =>
  data?.verification_state === "verified" &&
  (data?.payment_status === "Completed" || data?.payment_status === "Paid");

export default function Payment() {
  const { colors, orders, subscribePlan } = useContext(GlobalContext);
  const canChoosePayment = hasFeature(subscribePlan, "payment");
  const navigate = useNavigate();
  const { value, setValue, isModalOpen, setIsModalOpen } = usePaymentState();
  const [details, setDetails] = useState(null);
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [waitingSeconds, setWaitingSeconds] = useState(0);
  const orderId = orders?.order_id;
  const redirected = useRef(false);
  const refreshRef = useRef(null);
  const paid = isVerified(details);
  const awaiting = details?.verification_state === "awaiting_verification";
  const rejected = details?.verification_state === "rejected";

  // A visible elapsed-time counter, not a payment deadline. Verification
  // continues until the restaurant confirms or rejects the claim.
  useEffect(() => {
    if (!awaiting) {
      setWaitingSeconds(0);
      return undefined;
    }
    const startedAt = Date.now();
    const tick = () => setWaitingSeconds(Math.floor((Date.now() - startedAt) / 1000));
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [awaiting, orderId]);

  const waitingTime = `${String(Math.floor(waitingSeconds / 60)).padStart(2, "0")}:${String(waitingSeconds % 60).padStart(2, "0")}`;

  useEffect(() => {
    redirected.current = false;
    setDetails(null);
    setError("");
    if (!orderId) return undefined;

    let active = true;
    let pending = false;
    let requestBusy = false;

    const poll = async (notify = false) => {
      if (!active || redirected.current) return;
      if (requestBusy) { pending = true; return; }
      requestBusy = true;
      try {
        const latest = await getManualPaymentApi(orderId);
        if (!active) return;
        setDetails(latest);
        setError("");
        if (latest?.method) setValue(latest.method);
        if (isVerified(latest)) {
          redirected.current = true;

          setIsModalOpen(false);
          message.success("Payment verified. Opening your invoice.");
          navigate("/billing", { replace: true });
        } else if (notify === true) {
          message.info("Payment has not yet been verified.");
        }
      } catch (err) {
        if (active) {
          setError(err.response?.data?.message || err.response?.data?.error || err.userMessage || "Could not check payment status");
        }
      } finally {
        requestBusy = false;
        if (active) { setLoading(false); if (pending) { pending = false; poll(); } }
      }
    };

    refreshRef.current = (notify = false) => { if (redirected.current) return; setLoading(true); return poll(notify); };
    setLoading(true);
    poll();
    // Verify on SSE order changes, reconnection and window focus.
    const onEvent = (event) => {
      if (String(event.detail?.order_id || "") === String(orderId)) poll();
    };
    window.addEventListener("restro-order-sse", onEvent);
    window.addEventListener("restro-order-sse-connected", poll);
    window.addEventListener("focus", poll);
    return () => {
      active = false;
      refreshRef.current = null;
      window.removeEventListener("restro-order-sse", onEvent);
      window.removeEventListener("restro-order-sse-connected", poll);
      window.removeEventListener("focus", poll);
    };
  }, [orderId, navigate, setValue, setIsModalOpen]);

  const refresh = () => refreshRef.current?.(true);

  const cashClaim = async () => {
    if (!orderId || submitting || awaiting || paid) return;
    setSubmitting(true);
    try {
      const result = await submitManualPaymentApi({ order_id: orderId, method: "Cash", action: "claim" });
      if (!redirected.current) setDetails((previous) => ({ ...previous, ...result }));
      refreshRef.current?.();
      message.success("Cash claim submitted. Waiting for restaurant verification.");
    } catch (err) {
      message.error(err.response?.data?.message || err.response?.data?.error || err.userMessage || "Unable to submit cash payment");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <>
      <div className="payment_heading_container">
        <h1 className="payment_heading" style={{ color: colors.headingColor }}>
          {canChoosePayment ? "Choose Payment Method" : "Pay at the counter"}
        </h1>
      </div>
      {loading && <div style={{ textAlign: "center", margin: 12 }}><Spin /></div>}
      {error && <Alert type="warning" showIcon message={error} style={{ margin: 12 }} />}
      {details && (
        <div style={{ textAlign: "center", margin: 14 }}>
          <strong>Amount to Pay: ₹{details.amount}</strong>
          <div style={{ marginTop: 8 }}>
            {paid ? (
              <Alert type="success" showIcon message="Payment Confirmed" description="Opening your invoice..." />
            ) : awaiting ? (
              <div role="status" aria-live="polite" style={{ border: "1px solid #b6d9ff", background: "#eef7ff", borderRadius: 12, padding: "20px 12px", textAlign: "center" }}>
                <Spin size="large" />
                <div style={{ marginTop: 12, fontWeight: 700, fontSize: 16 }}>Waiting for restaurant confirmation</div>
                <div style={{ fontVariantNumeric: "tabular-nums", fontWeight: 700, fontSize: 24, margin: "8px 0" }}>{waitingTime}</div>
                <div style={{ fontSize: 13, lineHeight: 1.6 }}>Your payment claim has been submitted. The restaurant must verify the actual payment before your invoice opens automatically.</div>
                <div style={{ fontSize: 12, marginTop: 8, opacity: 0.8 }}>Payment status updates automatically when the restaurant confirms. Please keep this page open.</div>
              </div>
            ) : rejected ? (
              <Alert type="warning" showIcon message="Payment Verification Rejected" description="Please contact the restaurant or submit payment again." />
            ) : (
              <Alert type="info" showIcon message="Payment Not Yet Verified" description="Choose a payment method to continue." />
            )}
          </div>
        </div>
      )}
      {canChoosePayment && details && !paid && !awaiting && (
        <div className="payment_parent_container">
          <Radio.Group onChange={(event) => setValue(event.target.value)} value={value}>
            <Space direction="vertical">
              <div className="payment_child_container">
                <Radio id="Cash" value="Cash">
                  <div className="payment_mode_container">
                    <div className="payment_mode_img_container">
                      <img src={assetUrl(cashPayment)} alt="Cash" style={{ width: "100%", height: "100%" }} />
                    </div>
                    <span className="payment_mode_heading">Cash</span>
                  </div>
                </Radio>
              </div>
              <div className="payment_child_container">
                <Radio id="Scanner" value="UPI" disabled={!details.upi_available}>
                  <div className="payment_mode_container">
                    <div className="payment_mode_img_container">
                      <img src={assetUrl(scan)} alt="UPI QR" style={{ width: "100%", height: "100%" }} />
                    </div>
                    <span className="payment_mode_heading">UPI QR</span>
                  </div>
                </Radio>
              </div>
            </Space>
          </Radio.Group>
        </div>
      )}
      <div className="payment_btn_container">
        {canChoosePayment && details && !paid && !awaiting && (
          <button
            className="payment_btn_pay"
            disabled={submitting || loading || !orderId || details.order_status !== "Served" || (value === "UPI" && !details.upi_available)}
            style={{ background: colors.bannerColor, color: colors.backgroundTheme }}
            onClick={() => {
              if (value === "Cash") cashClaim();
              else if (value === "UPI") {
                setSubmitting(true);
                submitManualPaymentApi({ order_id: orderId, method: "UPI", action: "select" })
                  .then((result) => { setDetails((previous) => ({ ...previous, ...result })); setIsModalOpen(true); })
                  .catch((err) => message.error(err.response?.data?.message || err.response?.data?.error || "Could not select UPI payment"))
                  .finally(() => setSubmitting(false));
              }
              else message.warning("Please select a payment method.");
            }}
          >
            {submitting ? "Submitting..." : value === "Cash" ? "I Have Given Cash" : "Scan and Pay"}
          </button>
        )}
        {!awaiting && <button
          className="payment_btn_get_bill"
          disabled={loading || !details}
          style={{ background: paid ? colors.bannerColor : "grey", color: colors.backgroundTheme }}
          onClick={refresh}
        >
          {paid ? "Open Invoice" : "Check Payment Status"}
        </button>}
      </div>
      <Modal footer={null} visible={isModalOpen} onCancel={() => setIsModalOpen(false)}>
        {orderId && (
          <Scanner
            orderId={orderId}
            handleOk={() => setIsModalOpen(false)}
            onSubmitted={() => {
              setIsModalOpen(false);
              if (!redirected.current) setDetails((previous) => previous ? { ...previous, verification_state: "awaiting_verification" } : previous);
              refreshRef.current?.();
            }}
          />
        )}
      </Modal>
    </>
  );
}

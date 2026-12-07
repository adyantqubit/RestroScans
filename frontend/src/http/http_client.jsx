import axios from "axios";
import secureLocalStorage from "react-secure-storage";
import * as siteConfig from "../config/config";
import { resolveTenantSlug } from "../utils/tenant";

const PHONE_VERIFY = "verify your phone number";
let verifyRedirectStarted = false;

function needsPhoneAgain(error) {
  const data = (error && error.response && error.response.data) || {};
  const text = `${data.message || ""} ${data.detail || ""}`;
  return error && error.response && error.response.status === 403 && text.toLowerCase().includes(PHONE_VERIFY);
}

/** An unfinished order is still on this phone, but the saved OTP proof is missing or too old to use. */
function askToVerifyPhoneAgain() {
  if (typeof window === "undefined" || verifyRedirectStarted) return;
  const path = window.location.pathname.replace(/\/+$/, "");
  if (path.endsWith("/Verification")) return;
  const details = secureLocalStorage.getItem("customer_details") || {};
  const order = secureLocalStorage.getItem("order") || {};
  const phone = details.contact_number || order.customer_number || order.contact_number || "";
  if (!phone) return;
  verifyRedirectStarted = true;
  sessionStorage.setItem("restro-reverify", "1");
  sessionStorage.setItem("restro-reverify-phone", String(phone));
  window.location.assign("/Verification");
}

const API = axios.create({
  baseURL: siteConfig.default.apiBaseURL,
  timeout: siteConfig.default.apiTimeout,
  xsrfHeaderName: "X-CSRFToken",
  xsrfCookieName: "csrftoken",
});

API.interceptors.request.use(
  (config) => {
    const tenant = resolveTenantSlug();
    if (tenant) {
      config.headers["X-Tenant"] = tenant;
    }
    const orderToken = localStorage.getItem("orderToken");
    if (orderToken) {
      config.headers["X-Order-Token"] = orderToken;
    }
    return config;
  },
  (error) => Promise.reject(error)
);

/** A message that is safe to show to a customer for a failed request. */
export function friendlyErrorMessage(error) {
  if (!error) return "Something went wrong. Please try again.";
  if (error.code === "ECONNABORTED") return "The request took too long. Please check your connection and try again.";
  if (!error.response) return "Unable to reach the restaurant. Please check your internet connection.";
  const data = error.response.data || {};
  if (typeof data.message === "string" && data.message) return data.message;
  if (error.response.status >= 500) return "Something went wrong. Please try again.";
  return "We could not complete that request. Please try again.";
}

API.interceptors.response.use(
  (response) => response,
  (error) => {
    error.userMessage = friendlyErrorMessage(error);
    if (needsPhoneAgain(error)) askToVerifyPhoneAgain();
    return Promise.reject(error);
  }
);

export default API;

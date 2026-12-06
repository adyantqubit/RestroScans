import { useEffect, useState } from "react";
import siteConfig, { tenantFromHost } from "../../../../config/config";
import defaultLoginBackground from "../../../../assets/restroscans-login-bg.jpg";

export function loginBackgroundStyle(customUrl) {
  const image = customUrl || defaultLoginBackground;
  const shade = customUrl
    ? "linear-gradient(105deg, rgba(7,23,35,.65), rgba(9,48,54,.35)), "
    : "";
  return {
    backgroundImage: `${shade}url(${JSON.stringify(image)})`,
    backgroundSize: "cover",
    backgroundPosition: "center",
    backgroundRepeat: "no-repeat",
  };
}

export default function useRestaurantLoginBackground(enteredTenant) {
  const [backgroundUrl, setBackgroundUrl] = useState("");
  useEffect(() => {
    const tenant = tenantFromHost() || String(enteredTenant || "").trim().toLowerCase();
    if (!tenant) { setBackgroundUrl(""); return; }
    const controller = new AbortController();
    const base = String(siteConfig.staticBaseURL || "").replace(/\/+$/, "");
    fetch(`${base}/api/v1/login-background/`, {
      headers: {"X-Tenant": tenant}, signal: controller.signal, cache: "no-store",
    })
      .then(async response => {
        if (!response.ok) throw new Error(`Background API: HTTP ${response.status}`);
        return response.json();
      })
      .then(data => {
        if (!controller.signal.aborted) {
          const url = data?.image_url || "";
          setBackgroundUrl(url.startsWith("data:image/jpeg;base64,") ? url : "");
        }
      })
      .catch(error => {
        if (error.name !== "AbortError") console.error("Login background:", error);
      });
    return () => controller.abort();
  }, [enteredTenant]);
  return backgroundUrl;
}

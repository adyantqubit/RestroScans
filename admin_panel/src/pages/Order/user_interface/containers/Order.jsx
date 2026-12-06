


import React, { useEffect, useState, useRef } from "react";
import "./waiterOrderTag.css";
import httpClient from "../../../../http/http_client";
import axios from "axios";
import style from "../style/order.module.css";
import Header from "../../../../components/Header/Header";
import {
  loadOrderReport,
  loadDashboard,
  loadOrderCount,
  loadOrderItemCount,
  loadOrderItemBoard,
  loadOrderItems,
  loadOrders,
  displayDateTime,
  slipDateTime,
} from "../../services/orderService";
import { dateFromIso, IndiaDateInput, isoDate } from "../../../../utils/indiaDate";
import * as SortIcons from "react-icons/bs";

import {
  MdArrowDropDown,
  MdCancel,
  MdCheckCircle,
} from "react-icons/md";

import config, { tenantFromHost } from "../../../../config/config";
import { useNavigate, useLocation } from "react-router-dom";
import { useApp } from "../../../../Context/AppContext";
import PrintBill from "../../../Home/user_interface/components/PrintBill";
import { PrintKot } from "../../../Home/user_interface/components/PrintKot";
import { isAcceptedOrder, kitchenNotice } from "../../../../live/orderAlerts";
import { playChime } from "../../../../live/orderLive";
import DatePicker from "react-date-picker";
import {
  AiFillCalendar,
  AiOutlineCalendar,
  AiOutlineClose,
  AiOutlineSortAscending,
} from "react-icons/ai";
import * as EyeIcons from "react-icons/ai";
import Loader from "../../../../components/Loader/Loader";
import NewOrderDesk from "../components/NewOrderDesk";
import OrderForm from "../components/OrderForm";
import { useOrderState } from "../../usestate/orderState";
import RecordPage from "../../../../components/RecordPage/RecordPage";
import { saveAllOrderStatus } from "../../../Home/services/homeService";
import { buildBulkUpdate, nextServiceStep } from "../../../Home/services/todayOrderRules";

// Keep the existing icons, with a safe fallback for differing installed icon versions.
const safeIcon = (Icon, label) => Icon || (({ color, style, ...props }) => <span {...props} style={{ ...style, color }} aria-label={label}>{label}</span>);
const BsSortAlphaDown = safeIcon(SortIcons.BsSortAlphaDown, "A↓");
const BsSortAlphaDownAlt = safeIcon(SortIcons.BsSortAlphaDownAlt, "Z↓");
const BsSortNumericDown = safeIcon(SortIcons.BsSortNumericDown, "1↓");
const BsSortNumericDownAlt = safeIcon(SortIcons.BsSortNumericDownAlt, "9↓");
const AiFillEye = safeIcon(EyeIcons.AiFillEye, "View");
const money = value => Number.isFinite(Number(value)) ? Number(value).toFixed(2) : "0.00";

function formatOrderTableLocation(value) {
  const raw = String(value ?? '').trim();
  if (!raw) return '—';
  const parts = raw.split(/\s*[·|]\s*/);
  if (parts.length >= 2) {
    const floor = /^(direct|ground(?:\s+floor)?)$/i.test(parts[0]) ? 'Ground Floor' : parts[0];
    const table = /^(?:t|table\s*)?(\d+)$/i.exec(parts.slice(1).join(' ').trim());
    return `${floor} · ${table ? `Table ${Number(table[1])}` : parts.slice(1).join(' · ')}`;
  }
  const simple = /^(?:t|table\s*)?(\d+)$/i.exec(raw);
  return simple ? `Table ${Number(simple[1])}` : raw;
}

const ORDER_STATUS_FILTERS = [
  { value: "all", label: "All statuses" },
  { value: "Placed", label: "Placed" },
  { value: "Confirm", label: "Confirmed" },
  { value: "Cooked", label: "Cooked" },
  { value: "Served", label: "Served" },
  { value: "Cancelled", label: "Cancelled" },
];

const Order = ({ staffMode = false, focusOrderId = null, onFocusConsumed, specialAccess = {} }) => {
  const staffSection = typeof staffMode === "string" ? staffMode : "orders";
  const isStaff = Boolean(staffMode);
  const canVerifyGuestPayment = !isStaff || Boolean(specialAccess.can_verify_payments);
  const canAdjustComplaint = !isStaff || Boolean(specialAccess.can_adjust_complaints);
  const [staffError, setStaffError] = useState("");
  const [activity, setActivity] = useState({});
  const [paymentBusy, setPaymentBusy] = useState(null);
  const [activityError, setActivityError] = useState("");
  const latestOrders = useRef([]);
  const staffSectionRef = useRef(staffSection);
  staffSectionRef.current = staffSection;
  const [kitchenAlert, setKitchenAlert] = useState("");
  const activityBusy = useRef(false);
  const orderFetchBusy = useRef(false);
  const orderFetchQueued = useRef(false);
  const lastOrderFetchAt = useRef(0);
  const localStatusRefreshUntil = useRef(0);
  const lastVisibility = useRef(typeof document !== "undefined" ? document.visibilityState : "visible");
  const tenantActivityKey = () => `restroscans-item-seen:${getCurrentTenantName() || "default"}`;
  const seenItems = useRef(null);
  const readSeenItems = () => {
    if (seenItems.current === null) {
      try { seenItems.current = JSON.parse(sessionStorage.getItem(tenantActivityKey()) || "{}"); }
      catch { seenItems.current = {}; }
    }
    return seenItems.current;
  };
  const acknowledgeItems = async (orderId) => {
    const item = activity[String(orderId)];
    if (!item?.latest_item_id) return;
    try {
      await activityRequest("post", {
        action: "acknowledge_items",
        order_id: orderId,
        latest_item_id: Number(item.latest_item_id),
      });
      const seen = readSeenItems();
      seen[String(orderId)] = Number(item.latest_item_id);
      sessionStorage.setItem(tenantActivityKey(), JSON.stringify(seen));
      setActivity(old => ({
        ...old,
        [String(orderId)]: { ...old[String(orderId)], items_added: false, acknowledged_item_id: Number(item.latest_item_id) },
      }));
      await refreshActivity();
    } catch (error) {
      window.alert(error?.response?.data?.error || error?.message || "Could not acknowledge added items");
    }
  };
  const activityRequest = async (method, data) => {
    const url = "/api/v1/manual-payment/verify/";
    if (isStaff) {
      const session = JSON.parse(sessionStorage.getItem("restroStaffSession") || "null");
      if (!session?.token || !session?.tenant) throw new Error("Staff login required");
      const response = await axios({
        baseURL: config.staticBaseURL, url, method,
        headers: { Authorization: `Bearer ${session.token}`, "X-Tenant": session.tenant },
        ...(method === "get" ? { params: data } : { data })
      });
      return response.data;
    }
    const response = method === "get" ? await httpClient.get(url, { params: data }) : await httpClient.post(url, data);
    return response.data;
  };
  const refreshActivity = async () => {
    const ids = latestOrders.current.map(row => row.id).filter(Boolean);
    if (!ids.length || activityBusy.current) return;
    activityBusy.current = true;
    try {
      const response = await activityRequest("get", { activity: 1, order_ids: ids.join(",") });
      const seen = readSeenItems();
      const next = {};
      let changed = false;
      for (const [key, entry] of Object.entries(response.orders || {})) {
        const latest = Number(entry.latest_item_id || 0);
        const first = Date.parse(entry.first_item_at || "");
        const last = Date.parse(entry.last_item_at || "");
        // Only added lines (not the original cart) trigger an activity marker.
        const addedLater = Number.isFinite(first) && Number.isFinite(last) && last - first > 10000;
        const acknowledged = Number(entry.acknowledged_item_id || 0);
        if (seen[key] === undefined) {
          // Initial load: show only recent additions, not old historical orders.
          seen[key] = addedLater && Date.now() - last < 30 * 60 * 1000 ? 0 : latest;
          changed = true;
        }
        if (acknowledged > Number(seen[key] || 0)) {
          seen[key] = acknowledged;
          changed = true;
        }
        next[key] = { ...entry, items_added: addedLater && latest > Math.max(acknowledged, Number(seen[key] || 0)) };
      }
      if (changed) sessionStorage.setItem(tenantActivityKey(), JSON.stringify(seen));
      setActivity(next);
      setActivityError("");
    } catch (error) {
      setActivityError(error?.response?.data?.error || error?.message || "Live activity unavailable");
    } finally { activityBusy.current = false; }
  };
  const quickVerify = async (row, action) => {
    const approve = action === "confirm_paid";
    const prompt = approve
      ? `Have you independently confirmed receipt of ₹${Number(row.final_amount || 0).toFixed(2)} for ${row.order_id}?`
      : `Reject the payment claim for ${row.order_id}?`;
    if (!window.confirm(prompt)) return;
    setPaymentBusy(row.id);
    try {
      await activityRequest("post", { order_id: row.id, action });
      localStatusRefreshUntil.current = Date.now() + 2500;
      await allOrders({ force: true });
    } catch (error) {
      window.alert(error?.response?.data?.error || error?.message || "Payment verification failed");
    } finally { setPaymentBusy(null); }
  };
  const staffApi = async (method, payload) => {
    const session = JSON.parse(sessionStorage.getItem("restroStaffSession") || "null");
    if (!session?.token || !session?.tenant) throw new Error("Staff login required");
    const response = await axios({
      method, baseURL: config.staticBaseURL, url: "/api/v1/workforce/staff-operations/",
      headers: { Authorization: `Bearer ${session.token}`, "X-Tenant": session.tenant },
      ...(method === "get" ? { params: { section: staffSection, ...(payload ? { criteria: JSON.stringify(payload) } : {}) } } : { data: { section: staffSection, ...payload } }),
    });
    return response.data;
  };
  const { enableHeader } = useApp();
  var {
    fromDate,
    setFromDate,
    toDate,
    setToDate,
    allDateFilter,
    setAllDateFilter,
    allowFilter,
    setAllowFilter,
    dateValidation,
    setDateValidation,
    backendOrderCount,
    setOrderCount,
    orders,
    setOrders,
    listPerPage,
    setListPerPage,
    columnToSort,
    setColumnToSort,
    columnSortingOrder,
    setColumnSortingOrder,
    showSortingIcon,
    setShowSortingIcon,
    currentPage,
    setCurrentPage,
    searchText,
    setSearchText,
    restroDetail,
    setRestroDetail,
    gstFssai,
    setGstFsaai,
    orderItems,
    setOrderItems,
    openActionPopupModal,
    setOpenActionPopupModal,
    isLoader,
    setIsLoader,
    showDesk,
    setShowDesk,
  } = useOrderState();

  const navigate = useNavigate();
  const location = useLocation();

  const [editingOrderId, setEditingOrderId] = useState(null);
  const [complaintRequest, setComplaintRequest] = useState(null);
  const orderFormSectionRef = useRef(null);

  useEffect(() => {
    if (editingOrderId == null) return undefined;
    const frame = requestAnimationFrame(() => {
      orderFormSectionRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    });
    return () => cancelAnimationFrame(frame);
  }, [editingOrderId]);
  // Dashboard View Orders opens the existing Orders Module's original OrderForm.
  useEffect(() => {
    if (!isStaff || focusOrderId == null) return;
    setShowDesk(false);
    setComplaintRequest(null);
    setEditingOrderId(focusOrderId);
    onFocusConsumed?.();
  }, [focusOrderId, isStaff, onFocusConsumed, setShowDesk]);

  // Admin Dashboard passes the selected order's database ID in navigation state.
  useEffect(() => {
    const focusedId = location.state?.focusedOrderId;
    if (isStaff || focusedId == null) return;
    setShowDesk(false);
    setComplaintRequest(null);
    setEditingOrderId(focusedId);
    const remainingState = { ...location.state };
    delete remainingState.focusedOrderId;
    navigate(location.pathname + location.search + location.hash, {
      replace: true,
      state: Object.keys(remainingState).length ? remainingState : null,
    });
  }, [isStaff, location, navigate, setShowDesk]);

  const [orderStatusFilter, setOrderStatusFilter] = useState("all");

  useEffect(() => {
    if (isStaff) return;
    enableHeader();

    if (localStorage.getItem("globalPageIndex")) {
      currentPage = parseInt(localStorage.getItem("globalPageIndex"));
      setCurrentPage(parseInt(localStorage.getItem("globalPageIndex")));
    }
  }, []);

  useEffect(() => {
    getCountofOrder();
    getOrderItems();
  }, []);

  useEffect(() => {
    allOrders({ force: true });
    localStorage.setItem("globalPageIndex", currentPage);

    setDateValidation(false);
  }, [
    columnToSort,
    columnSortingOrder,
    currentPage,
    searchText,
    listPerPage,
    allowFilter,
    orderStatusFilter,
  ]);

  const getCurrentTenantName = () => {
    try {
      const adminTenant = JSON.parse(localStorage.getItem("tenantInfo") || "null");
      if (adminTenant?.tenant_name) return adminTenant.tenant_name;
    } catch (error) {
      console.warn("Invalid tenantInfo", error);
    }
    try {
      const staffSession = JSON.parse(sessionStorage.getItem("restroStaffSession") || "null");
      if (staffSession?.tenant_name) return staffSession.tenant_name;
      if (staffSession?.tenant) return staffSession.tenant;
    } catch (error) {
      console.warn("Invalid staff session", error);
    }
    return tenantFromHost() || null;
  };

  const acknowledgeComplaint = async (order) => {
    const ids = order.unread_complaint_ids || [];
    if (!ids.length) return;
    try {
      await activityRequest("post", { action: "acknowledge_complaints", order_id: order.id, item_ids: ids });
      const removeAcknowledged = rows => rows.map(row => String(row.id) === String(order.id)
        ? { ...row, unread_complaint_ids: (row.unread_complaint_ids || []).filter(id => !ids.includes(id)) } : row);
      latestOrders.current = removeAcknowledged(latestOrders.current);
      setOrders(removeAcknowledged);
      await allOrders({ force: true });
    } catch (error) {
      window.alert(error?.response?.data?.error || error.message || "Could not acknowledge complaint");
    }
  };

  const getCountofOrder = async () => {
    const tenant = getCurrentTenantName();
    if (isStaff) return;
    const response = await loadOrderCount(tenant);
    setOrderCount(response.orderCount);
    setGstFsaai(response.setting);
    setRestroDetail(response.tenant);
    setOrderItems(response.order_item);
  };

  const allOrders = async ({ force = false } = {}) => {
    if (orderFetchBusy.current) {
      if (force) orderFetchQueued.current = true;
      return;
    }
    if (!force && Date.now() - lastOrderFetchAt.current < 1800) return;
    orderFetchBusy.current = true;
    lastOrderFetchAt.current = Date.now();
    try {
      const tenant = getCurrentTenantName();
      const paginationDetails = {
        currentPage: currentPage,
        listPerPage: listPerPage,
      };
      const filteringCriteria = {
        paginationDetails: paginationDetails,
        columnToSort: columnToSort,
        columnSortingOrder: columnSortingOrder,
        searchText: searchText.trim(),
        ...(orderStatusFilter === "all" ? {} : { filters: { order_status: orderStatusFilter } }),
      };

      if (allDateFilter) {
        let copyToDate = new Date(toDate);
        copyToDate.setDate(copyToDate.getDate() + 1);

        filteringCriteria["startDate"] = fromDate;
        filteringCriteria["endDate"] = copyToDate;
      }

      // SHARED_ORDERS_FRONTEND_V1: backend uses Admin's order listing rules.
      if (isStaff) {
        try {
          const data = await staffApi("get", filteringCriteria);
          const returnedRows = Array.isArray(data.results) ? data.results : [];
          const rankedRows = returnedRows;
          const pageSize = Math.max(1, Number(listPerPage) || 10);
          const pageNumber = Math.max(1, Number(currentPage) || 1);
          const totalCount = Number(data.orderListCount ?? data.totalCount ?? rankedRows.length);
          // Compatible with both paginated and legacy full-list staff responses.
          // A full-list response must be sliced locally; already paginated responses must not.
          const visibleRows = rankedRows.length > pageSize
            ? rankedRows.slice((pageNumber - 1) * pageSize, pageNumber * pageSize)
            : rankedRows;
          setOrderCount(Number.isFinite(totalCount) ? totalCount : returnedRows.length);
          // Staff list already includes the items for the current page.
          const complaintCounts = new Map();
          for (const item of (data.order_items || [])) {
            if (!String(item.customer_complaint || "").trim()) continue;
            const key = String(item.order_id_id);
            complaintCounts.set(key, (complaintCounts.get(key) || 0) + 1);
          }
          const rowsWithComplaints = visibleRows.map(row => ({
            ...row,
            complaint_count: Math.max(Number(row.complaint_count) || 0, complaintCounts.get(String(row.id)) || 0),
          }));
          latestOrders.current = rowsWithComplaints;
          setOrders(rowsWithComplaints);
          void refreshActivity();
          setOrderItems(data.order_items || []);
          setRestroDetail(data.restaurant || {});
          setGstFsaai(data.settings || {});
          setStaffError("");
        } catch (err) {
          setStaffError(err?.response?.data?.error || err.message || "Could not load orders");
          setOrders([]); setOrderCount(0);
        } finally { setIsLoader(false); }
        return;
      }
      var response = await loadOrders(tenant, filteringCriteria);
      setIsLoader(false);
      latestOrders.current = response.orderList || [];
      setOrders(response.orderList);
      void refreshActivity();

      setOrderCount(response.orderListCount);
    } finally {
      orderFetchBusy.current = false;
      if (orderFetchQueued.current) {
        orderFetchQueued.current = false;
        // Only one trailing refresh if a local mutation occurred during an in-flight request.
        queueMicrotask(() => liveOrdersRef.current?.({ force: true }));
      }
    }
  };
  // Use the latest filter/page state for SSE refreshes. A locally saved status
  // already triggers its own list fetch; ignore the corresponding SSE echo.
  const liveOrdersRef = useRef(null);
  liveOrdersRef.current = allOrders;
  useEffect(() => {
    let pending = null;
    let complaintPending = false;
    const onLive = (event) => {
      const detail = event.detail || {};
      if (staffSectionRef.current === "kitchen" && isAcceptedOrder(detail)) {
        playChime("kitchen");
        setKitchenAlert(kitchenNotice(detail));
        setCurrentPage(1);
      }
      const complaint = detail.event_type === "OrderModified" && /^(Customer complaint on order |Complaint acknowledged on order )/.test(String(detail.summary || ""));
      if (complaint) complaintPending = true;
      if (!complaintPending && Date.now() < localStatusRefreshUntil.current) return;
      if (pending) clearTimeout(pending);
      pending = setTimeout(() => {
        pending = null;
        const force = complaintPending;
        complaintPending = false;
        if (force || Date.now() >= localStatusRefreshUntil.current) liveOrdersRef.current?.({ force });
      }, 650);
    };
    window.addEventListener('order-live', onLive);
    return () => { clearTimeout(pending); window.removeEventListener('order-live', onLive); };
  }, []);
  useEffect(() => {
    const onVisibility = () => {
      const now = document.visibilityState;
      if (lastVisibility.current === "hidden" && now === "visible") {
        liveOrdersRef.current?.();
      }
      lastVisibility.current = now;
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, []);
  const getOrderItems = async () => {
    const tenant = getCurrentTenantName();
  };
  const handlePageChange = async (pageNumber) => {
    if (allDateFilter == false) {
      setFromDate(null);
      setToDate(null);
    }

    localStorage.setItem("globalPageIndex", pageNumber);

    setCurrentPage(pageNumber);
  };
  const openMenuDetails = (id) => {
    alert(id);
  };

  const showServiceStep = (orderDetail) => {
    const step = nextServiceStep(orderDetail);
    if (!step) return false;
    if (!isStaff || staffSection === "orders" || (staffSection === "billing" && specialAccess?.can_bill_service)) return true;
    return staffSection === "kitchen" && orderDetail.order_status === "Confirm";
  };

  const advanceOrder = async (orderDetail) => {
    const step = nextServiceStep(orderDetail);
    if (!step) return;
    localStatusRefreshUntil.current = Date.now() + 2500;
    if (isStaff) {
      const action = orderDetail.order_status === "Placed" ? "confirm"
        : orderDetail.order_status === "Confirm" ? "cooked" : "serve";
      try { await staffApi("post", { action, order_id: orderDetail.id }); await allOrders({ force: true }); }
      catch (err) {
        localStatusRefreshUntil.current = 0;
        setStaffError(err?.response?.data?.error || err.message || "Order update failed");
      }
      return;
    }
    try {
      const tenant = getCurrentTenantName();
      const result = await saveAllOrderStatus(tenant, buildBulkUpdate([orderDetail], step.change));
      if (result && result.success) await allOrders({ force: true });
      else localStatusRefreshUntil.current = 0;
    } catch (err) {
      localStatusRefreshUntil.current = 0;
      throw err;
    }
  };

  const sortOrderId = (columnName) => {
    if (columnToSort == columnName) {
      if (columnSortingOrder == "descending") {
        setColumnSortingOrder("ascending");
      } else {
        setColumnSortingOrder("descending");
      }
    }
    setColumnToSort(columnName);
  };

  var backgroundColor = 1;

  const openOrderDetails = (id) => {
    alert(id);
  };

  function ExtractDateTime(format) {
    return displayDateTime(format);
  }

  function hideDropdown() {
    if (orders && orders.length > 0) {
      ((document.getElementById("dropdown") || { style: {} }).style.display = "");
    }
  }

  const handleFilterData = async () => {
    if (fromDate == null || toDate == null) {
      setDateValidation(true);
    } else {
      setAllDateFilter(true);
      setDateValidation(false);
      if (currentPage != 1) {
        localStorage.setItem("globalPageIndex", 1);
        setCurrentPage(1);
      } else {
        setAllowFilter(!allowFilter);
      }
    }
  };

  const handleClearFilter = () => {
    setFromDate(null);
    setToDate(null);

    const fromInput = document.getElementById("fromDate");
    if (fromInput) fromInput.value = "";
    const toInput = document.getElementById("toDate");
    if (toInput) toInput.value = "";
    setAllDateFilter(false);
    handlePageChange(1);
    setAllowFilter(!allowFilter);
  };

  const closeOrderForm = () => {
    setShowDesk(false);
    setEditingOrderId(null);
    setComplaintRequest(null);
  };

  return (
    <RecordPage
      title="Orders"
      formSectionRef={orderFormSectionRef}
      formOpen={showDesk || editingOrderId != null}
      formTitle={showDesk ? "New order" : (editingOrderId ? "Edit order" : "Order")}
      onToggleForm={() => {
        if (showDesk || editingOrderId != null) closeOrderForm();
        else setShowDesk(true);
      }}
      collapsedFormLabel={isStaff ? "Show form" : "New order"}
      form={showDesk ? (
        <NewOrderDesk onBack={() => { setShowDesk(false); allOrders(); }} />
      ) : editingOrderId ? (
        <OrderForm
          key={editingOrderId}
          embedded
          recordId={editingOrderId}
          complaintRequest={complaintRequest}
          staffMode={isStaff}
          canAdjustComplaints={canAdjustComplaint}
          onSaved={() => { closeOrderForm(); allOrders(); }}
          onClose={closeOrderForm}
        />
      ) : null}
      searchPlaceholder="Search order id, table, or status"
      onSearch={(value) => {
        setCurrentPage(1);
        setSearchText(value);
      }}
      filterValue={orderStatusFilter}
      filterOptions={ORDER_STATUS_FILTERS}
      onFilter={(value) => {
        setCurrentPage(1);
        setOrderStatusFilter(value);
      }}
      total={backendOrderCount}
      currentPage={currentPage}
      listPerPage={listPerPage}
      onPageChange={handlePageChange}
      setListPerPage={setListPerPage}
      setCurrentPage={setCurrentPage}
      hasRows={Boolean(orders && orders.length > 0)}
    >
      {staffError && <div role="alert" style={{ color: "#b91c1c", padding: 12 }}>{staffError}</div>}
      {staffSection === "kitchen" && kitchenAlert ? (
        <div role="status" style={{ margin: "0 0 12px", padding: "12px 16px", borderRadius: 10, background: "#e7f6ef", color: "#0f6b45", fontWeight: 700 }}>{kitchenAlert}</div>
      ) : null}
      {isLoader == true ? <Loader /> :
        <div >

          <div className={style.dateFilterContainer}>
            <div className={style.filterButtonContainer}>
              <div className={style.dateContainer}>
                <div className={style.datepicker1}>
                  <IndiaDateInput
                    id="fromDate"
                    label="From date"
                    max={isoDate(new Date())}
                    value={isoDate(fromDate)}
                    onChange={(value) => {
                      setFromDate(dateFromIso(value));
                      setDateValidation(false);
                    }}
                  />
                </div>
                <div className={style.datepicker1}>
                  <IndiaDateInput
                    id="toDate"
                    label="To date"
                    min={fromDate ? isoDate(fromDate) : undefined}
                    max={isoDate(new Date())}
                    value={isoDate(toDate)}
                    disabled={fromDate == null}
                    onChange={(value) => {
                      setToDate(dateFromIso(value));
                      setDateValidation(false);
                    }}
                  />
                </div>
              </div>
              <div className={style.dateValidation}>
                {dateValidation && "Please enter start and end date!"}{" "}
              </div>
            </div>
            <div className={style.filterButtonContainer}>
              <button
                onClick={handleFilterData}
                className={style.filterButtonSpace}
              >
                Filter
              </button>
              <button
                onClick={handleClearFilter}
                className={style.filterButtonSpace}
              >
                Clear filter
              </button>
            </div>
          </div>

          <div className={style.orderListSection}>
            <div className={style.tableContainer}>
              <div className={`${style.table} rsAlignedOrdersTable ${isStaff ? "rsStaffOrdersTable" : "rsAdminOrdersTable"}`}>
                <div
                  className={style.tableHeadingContainer}
                >
                  <div
                    className={style.sNoColumn}
                  >
                    S.No{" "}
                  </div>
                  <div
                    className={style.actionColumn}
                  >
                    Action
                  </div>
                  <div
                    className={style.OrderIdColumn}
                    onClick={(e) => {
                      setShowSortingIcon(false);
                      sortOrderId("order_id");
                    }}
                    onMouseEnter={(e) => {
                      if (columnToSort != "order_id") {
                        setShowSortingIcon("order_id");
                      }
                    }}
                    onMouseLeave={(e) => {
                      if (columnToSort != "order_id") {
                        setShowSortingIcon("");
                      }
                    }}
                  >
                    Order ID{" "}
                    {columnToSort == "order_id" &&
                      columnSortingOrder == "ascending" && (
                        <BsSortNumericDown className={style.sortingIcon} />
                      )}
                    {columnToSort == "order_id" &&
                      columnSortingOrder == "descending" && (
                        <BsSortNumericDownAlt className={style.sortingIcon} />
                      )}
                    {columnToSort != "order_id" && showSortingIcon == "order_id" && (
                      <BsSortNumericDown
                        color="grey"
                        className={style.sortingIcon}
                      />
                    )}
                  </div>
                  <div
                    className={style.tableNoColumn}
                    onClick={(e) => {
                      setShowSortingIcon(false);
                      sortOrderId("table_number");
                    }}
                    onMouseEnter={(e) => {
                      if (columnToSort != "table_number") {
                        { }
                        setShowSortingIcon("table_number");
                        { }
                      }
                    }}
                    onMouseLeave={(e) => {
                      if (columnToSort != "table_number") {
                        { }
                        setShowSortingIcon("");
                        { }
                      }
                    }}
                  >
                    Table No{" "}
                    {columnToSort == "table_number" &&
                      columnSortingOrder == "ascending" && (
                        <BsSortNumericDown className={style.sortingIcon} />
                      )}
                    {columnToSort == "table_number" &&
                      columnSortingOrder == "descending" && (
                        <BsSortNumericDownAlt className={style.sortingIcon} />
                      )}
                    {columnToSort != "table_number" && showSortingIcon == "table_number" && (
                      <BsSortNumericDown
                        color="grey"
                        className={style.sortingIcon}
                      />
                    )}
                  </div>

                  <div
                    className={style.orderStatusColumn}
                    onClick={(e) => {
                      setShowSortingIcon(false);
                      sortOrderId("order_status");
                    }}
                    onMouseEnter={(e) => {
                      if (columnToSort != "order_status") {
                        { }
                        setShowSortingIcon("order_status");
                        { }
                      }
                    }}
                    onMouseLeave={(e) => {
                      if (columnToSort != "order_status") {
                        { }
                        setShowSortingIcon("");
                        { }
                      }
                    }}
                  >
                    {" "}
                    Order Status
                    {columnToSort == "order_status" &&
                      columnSortingOrder == "ascending" && (
                        <BsSortAlphaDown className={style.sortingIcon} />
                      )}
                    {columnToSort == "order_status" &&
                      columnSortingOrder == "descending" && (
                        <BsSortAlphaDownAlt className={style.sortingIcon} />
                      )}
                    {/* {columnToSort != "order_status" && showSortingIcon && ( */}
                    {columnToSort != "order_status" && showSortingIcon == "order_status" && (
                      <BsSortAlphaDown color="grey" className={style.sortingIcon} />
                    )}
                  </div>

                  <div
                    className={style.paymentStatusColumn}
                    onClick={(e) => {
                      setShowSortingIcon(false);
                      sortOrderId("payment_status");
                    }}
                    onMouseEnter={(e) => {
                      if (columnToSort != "payment_status") {
                        { }
                        setShowSortingIcon("payment_status");
                        { }
                      }
                    }}
                    onMouseLeave={(e) => {
                      if (columnToSort != "payment_status") {
                        { }
                        setShowSortingIcon("");
                        { }
                      }
                    }}
                  >
                    Payment Status
                    {columnToSort == "payment_status" &&
                      columnSortingOrder == "ascending" && (
                        <BsSortAlphaDown className={style.sortingIcon} />
                      )}
                    {columnToSort == "payment_status" &&
                      columnSortingOrder == "descending" && (
                        <BsSortAlphaDownAlt className={style.sortingIcon} />
                      )}
                    {columnToSort != "payment_status" && showSortingIcon == "payment_status" && (
                      <BsSortAlphaDown color="grey" className={style.sortingIcon} />
                    )}
                  </div>

                  <div className={style.subtotalColumn}>Sub-Total</div>
                  <div className={style.billDiscountColumn}>Discount</div>
                  <div
                    className={style.cgstColumn}
                  >
                    CGST
                  </div>
                  <div
                    className={style.sgstColumn}
                  >
                    SGST
                  </div>
                  <div
                    className={style.finalRupees}
                  >
                    Final Amount
                  </div>
                  <div
                    className={style.dateColumn}
                    onClick={(e) => {
                      setShowSortingIcon(false);
                      sortOrderId("date");
                    }}
                    onMouseEnter={(e) => {
                      if (columnToSort != "date") {
                        { }
                        setShowSortingIcon("date");
                        { }
                      }
                    }}
                    onMouseLeave={(e) => {
                      if (columnToSort != "date") {
                        { }
                        setShowSortingIcon("");
                      }
                    }}
                  >
                    Date
                    {columnToSort == "date" &&
                      columnSortingOrder == "ascending" && (
                        <BsSortNumericDown className={style.sortingIcon} />
                      )}
                    {columnToSort == "date" &&
                      columnSortingOrder == "descending" && (
                        <BsSortNumericDownAlt className={style.sortingIcon} />
                      )}
                    {columnToSort != "date" && showSortingIcon == "date" && (
                      <BsSortNumericDown
                        color="grey"
                        className={style.sortingIcon}
                      />
                    )}
                  </div>
                  <div
                    className={style.totalColumn}
                  >
                    Time
                  </div>
                  <div
                    className={style.discountColumn}
                  >
                    Get Bill
                  </div>
                  <div
                    className={style.loayltyColumn}
                  >
                    Get KOT
                  </div>
                </div>
                <div
                  className={style.tableDataContainer}
                  style={{
                    backgroundColor: "#efefef",
                  }}
                >
                  {orders && orders.length > 0 ? (
                    orders.map((orderDetail, index) => {
                      return (
                        <div
                          key={index}
                          className={style.tableData}
                          style={{
                            padding: "2px",
                            marginTop: "2px",
                            marginBottom: orders.length === index + 1 ? "2px" : "0px",
                            minHeight: "46px",
                            backgroundColor: activity[String(orderDetail.id)]?.verification_state === "awaiting_verification"
                              ? "#fff0b3"
                              : activity[String(orderDetail.id)]?.items_added
                                ? "#dbeafe"
                                : backgroundColor++ % 2 == 0 ? "white" : "#1677ff14",
                            boxSizing: "border-box",
                            width: "100%",
                          }}
                        >
                          <div
                            className={`${style.sNoColumn} ${style.commonColumnData} `}
                          >
                            {currentPage * listPerPage - listPerPage + index + 1}
                          </div>
                          <div
                            className={`${style.actionColumn} ${style.commonColumnData} `}

                          >
                            <AiFillEye
                              style={{ fontSize: 15, color: "rgb(24, 94, 224)" }}
                              onClick={() => {
                                setShowDesk(false);
                                setComplaintRequest(null);
                                setEditingOrderId(orderDetail.id);
                              }}
                            />
                          </div>

                          <div
                            className={`${style.OrderIdColumn} ${style.commonColumnData} `}

                          >
                            {/* <span
                        // onClick={() => {
                        //     navigate(`/update-order/${orderDetail.id}`, {
                        //         state: { id: orderDetail.id },
                        //     });
                        // }}
                        > */}
                            {" "}
                            {orderDetail.order_id}
                          </div>

                          <div
                            className={`${style.tableNoColumn} ${style.commonColumnData} `}

                          >
                            {/* <span
                        // onClick={() => {
                        //     navigate(`/update-order/${orderDetail.id}`, {
                        //         state: { id: orderDetail.id },
                        //     });
                        // }}
                        > */}
                            {" "}
                            <span className="rsOrderTableLocation" title={formatOrderTableLocation(orderDetail.table_number)}>
                              {formatOrderTableLocation(orderDetail.table_number)}
                            </span>
                            {['Waiter', 'Admin', 'Customer'].includes(orderDetail.order_created_by) && (
                              <span
                                className="rsWaiterOrderTag"
                                title={orderDetail.order_created_by === 'Waiter'
                                  ? `Order taken by ${orderDetail.waiter_name || 'Staff'}${orderDetail.waiter_contact_number ? ` · Staff contact: ${orderDetail.waiter_contact_number}` : ''}`
                                  : `Order placed by ${orderDetail.order_created_by}`}
                              >
                                <span className="rsWaiterOrderDot" aria-hidden="true" />
                                <span className="rsWaiterOrderName">
                                  {orderDetail.order_created_by === 'Waiter'
                                    ? `Waiter: ${orderDetail.waiter_name || 'Staff'}`
                                    : `Order: ${orderDetail.order_created_by}`}
                                </span>
                              </span>
                            )}
                          </div>

                          <div
                            className={`${style.orderStatusColumn} ${style.commonColumnData} `}
                            style={{ display: "flex", justifyContent: "center", gap: "6px", flexWrap: "wrap" }}
                          >
                            {staffSection === "kitchen" && orderDetail.order_status !== "Placed" && orderDetail.order_status !== "Cancelled" ? (
                              <button type="button" className="desk-action" onClick={() => PrintKot(
                                orderDetail,
                                orderItems?.filter((line) => line.item_status != "cancelled" && line.order_id == orderDetail.order_id),
                                restroDetail,
                                gstFssai
                              )}>Print KOT</button>
                            ) : null}
                            {showServiceStep(orderDetail) ? (
                              <button type="button" className="desk-action" onClick={() => advanceOrder(orderDetail)}>
                                {nextServiceStep(orderDetail).label}
                              </button>
                            ) : null}
                            {orderDetail.order_status}
                            {(orderDetail.unread_complaint_ids || []).length > 0 && (
                              <button type="button" title="View customer complaints"
                                onClick={() => {
                                  setShowDesk(false);
                                  acknowledgeComplaint(orderDetail);
                                  setComplaintRequest({ orderId: orderDetail.id });
                                  setEditingOrderId(orderDetail.id);
                                }}
                                style={{ border: "1px solid #b91c1c", borderRadius: 5, background: "#dc2626", color: "white", padding: "7px 10px", fontSize: 12, fontWeight: 700, cursor: "pointer", whiteSpace: "nowrap" }}>
                                Complaint ({(orderDetail.unread_complaint_ids || []).length})
                              </button>
                            )}
                            {activity[String(orderDetail.id)]?.items_added && (
                              <button type="button" title="New items added - click to acknowledge"
                                onClick={() => acknowledgeItems(orderDetail.id)}
                                style={{ border: "1px solid #eab308", borderRadius: 5, background: "#facc15", color: "#1f2937", padding: "7px 10px", fontSize: 12, fontWeight: 700, cursor: "pointer", whiteSpace: "nowrap" }}>
                                New Item
                              </button>
                            )}
                          </div>
                          <div className={`${style.paymentStatusColumn} ${style.commonColumnData} `}>
                            {canVerifyGuestPayment && activity[String(orderDetail.id)]?.verification_state === "awaiting_verification" ? (
                              <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 4, width: "100%" }}>
                                <button type="button" title="Approve after checking actual payment"
                                  aria-label={`Approve payment ${orderDetail.order_id}`}
                                  disabled={paymentBusy === orderDetail.id}
                                  onClick={() => quickVerify(orderDetail, "confirm_paid")}
                                  style={{ border: 0, borderRadius: 5, background: "#15803d", color: "white", padding: 0, width: 28, height: 28, flexShrink: 0, cursor: "pointer", fontWeight: 700 }}>✓</button>
                                <button type="button" title="Reject payment claim"
                                  aria-label={`Reject payment ${orderDetail.order_id}`}
                                  disabled={paymentBusy === orderDetail.id}
                                  onClick={() => quickVerify(orderDetail, "reject")}
                                  style={{ border: 0, borderRadius: 5, background: "#b91c1c", color: "white", padding: 0, width: 28, height: 28, flexShrink: 0, cursor: "pointer", fontWeight: 700 }}>✕</button>
                              </div>
                            ) : orderDetail.payment_status}
                          </div>
                          <div
                            className={`${style.subtotalColumn} ${style.commonColumnData} `}
                          >
                            {money(orderDetail.sub_total)}
                          </div>
                          <div
                            className={`${style.billDiscountColumn} ${style.commonColumnData} `}
                            title={Number(orderDetail.loyality_point_price) > 0 ? `Includes loyalty ${money(orderDetail.loyality_point_price)}` : "Discount in rupees"}
                          >
                            {money(Number(orderDetail.discount_rupees || 0) + Number(orderDetail.loyality_point_price || 0))}
                          </div>
                          <div
                            className={`${style.cgstColumn} ${style.commonColumnData} `}
                          >
                            {money(orderDetail.cgst)}
                          </div>
                          <div
                            className={`${style.sgstColumn} ${style.commonColumnData} `}
                          >
                            {money(orderDetail.sgst)}
                          </div>
                          <div
                            className={`${style.finalRupees} ${style.commonColumnData} `}
                          >
                            {money(orderDetail.final_amount)}
                          </div>
                          <div
                            className={`${style.dateColumn} ${style.commonColumnData} `}
                          >
                            {ExtractDateTime(orderDetail.date).date}
                          </div>
                          <div
                            className={`${style.totalColumn} ${style.commonColumnData} `}
                          >
                            {ExtractDateTime(orderDetail.date).time}
                          </div>
                          <div
                            className={`${style.discountColumn} ${style.commonColumnData} `}
                          >
                            {orderDetail.order_status != "Cancelled" ? (
                              <div
                                style={{
                                  backgroundColor: "green",
                                  color: "white",
                                  padding: "3px 8px",
                                  borderRadius: "50px",
                                  cursor: "pointer",
                                  fontSize: "10px",
                                }}
                                onClick={(e) => {
                                  openActionPopupModal = orderDetail;
                                  setOpenActionPopupModal(orderDetail);
                                  PrintBill(
                                    openActionPopupModal,
                                    orderItems?.filter((o) => {
                                      return (
                                        o.order_id == openActionPopupModal.order_id
                                      );
                                    }),
                                    restroDetail,
                                    gstFssai
                                  );
                                }}
                              >
                                {" "}
                                Get Bill
                              </div>
                            ) : (
                              "---"
                            )}
                          </div>
                          <div
                            className={`${style.loayltyColumn} ${style.commonColumnData} `}
                          >
                            {orderDetail.order_status != "Placed" &&
                              orderDetail.order_status != "Cancelled" ? (
                              <div
                                style={{
                                  backgroundColor: "green",
                                  color: "white",
                                  padding: "3px 8px",
                                  borderRadius: "50px",
                                  cursor: "pointer",
                                  fontSize: "10px",
                                }}
                                onClick={(e) =>
                                  PrintKot(
                                    orderDetail,
                                    orderItems?.filter(
                                      (o) =>
                                        o.item_status != "cancelled" &&
                                        o.order_id == orderDetail.order_id
                                    ),
                                    restroDetail,
                                    gstFssai
                                  )
                                }
                              >
                                {" "}
                                Print KOT
                              </div>
                            ) : (
                              "---"
                            )}

                          </div>

                        </div>
                      );
                    })
                  ) : (
                    <div style={{ textAlign: "center" }}>No records found!</div>
                  )}
                </div>
              </div>
            </div>
          </div>

        </div>
      }
    </RecordPage>
  );
};

export default Order;

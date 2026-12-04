import React, { useContext, useEffect, useState } from 'react';
import { useNavigate } from "react-router-dom";
import '../style/InvoiceDetail.css';
import { GlobalContext } from "../../../../context/Context";
import secureLocalStorage from "react-secure-storage";
import Payment from "../../../Payment/user_interface/containers/Payment";
import { getOrderItemsAndOrderAPI, extractOrderDateTime } from '../../../Order/services/orderService';
import Spinner from "../../../../components/Spinner/Spinner";
import { useInvoiceDetailState } from "../../usestate/invoiceDetailState";

export default function InvoiceDetail() {
  // get colors from context
  var {
    colors,
    setCart,
    rupee_sign,
    setOrderItem,
    orderItems: contextItems,
    setOrders,
    orders: contextOrder,
  } = useContext(GlobalContext);

  const orders = contextOrder?.order_id ? contextOrder : (secureLocalStorage.getItem("order") || {});
  const orderItems = Array.isArray(contextItems) ? contextItems.filter(Boolean) : [];
  const money = value => Number.isFinite(Number(value)) ? Number(value).toFixed(2) : "0.00";
  var i = 1;

  var backgroundColor = 1;

  var customerDetail = secureLocalStorage.getItem('customer_details');

  var { isLoading, setLoading } = useInvoiceDetailState();

  useEffect(() => {
    getOrderItemsAndOrder();
  }, [orders?.order_id]);

  const getOrderItemsAndOrder = async () => {
    const orderId = orders?.order_id;
    if (!orderId) return;
    setLoading(true);
    try {
      const response = await getOrderItemsAndOrderAPI({ order: orderId }, localStorage.getItem("tenantName"));
      if (!response?.order || !Array.isArray(response.orderItem)) return;
      secureLocalStorage.setItem("order", response.order);
      secureLocalStorage.setItem("orderItem", response.orderItem);
      setOrderItem(response.orderItem);
      setOrders(response.order);
    } catch (error) {
      console.error("Unable to load order", error);
    } finally {
      setLoading(false);
    }
  };

  function ExtractDateTime(format) {
    return extractOrderDateTime(format);
  }

  if (!orders?.order_id) return <div role="status" style={{ padding: 20 }}>No active order. Please return to the menu.</div>;

  return (
    <>
      {isLoading ? (
        <Spinner />
      ) : (
        <>
          <div
            className="inv_details_container"
            style={{ background: colors.backgroundTheme }}
          >
            <div
              className="inv_heading_container"
              style={{ color: colors.headingColor }}
            >
              Invoice Details

            </div>

            <div className="inv_parent_container">
              <div className="inv_Details_container">
                <div className="inv_details_1">
                  <span className="inv_details_heading">Order Id </span>
                  <span className="inv_details_colon">: </span>
                  <span className="inv_details_value">{orders.order_id}</span>
                </div>
                <div className="inv_details_1">
                  <span className="inv_details_heading">Table Number </span>
                  <span className="inv_details_colon">: </span>
                  <span className="inv_details_value">
                    {orders.table_number}
                  </span>
                </div>
                <div className="inv_details_1">
                  <span className="inv_details_heading">Name </span>
                  <span className="inv_details_colon">: </span>
                  {orders.customer_name ? (
                    <>
                      <span className="invoice_details_value">
                        {orders.customer_name}
                      </span>
                    </>
                  ) : (
                    <>
                      <span className="invoice_details_value">-</span>
                    </>
                  )}
                </div>
                <div className="inv_details_1">
                  <span className="inv_details_heading">Contact Number </span>
                  <span className="inv_details_colon">: </span>
                  <span className="inv_details_value">
                    {customerDetail?.contact_number || "—"}
                  </span>
                </div>
                <div className="inv_details_1">
                  <span className="inv_details_heading">Date </span>
                  <span className="inv_details_colon">: </span>
                  <span className='inv_details_value'>{ExtractDateTime(orders.date).date}</span>
                </div>
                <div className="inv_details_1">
                  <span className="inv_details_heading">Time </span>
                  <span className="inv_details_colon">: </span>
                  <span className='inv_details_value'>{ExtractDateTime(orders.date).time}</span>
                </div>
              </div>

              <div class="inv_horizontal_line"></div>

              <div className="inv_table_heading_container">
                <div className="inv_data_container">
                  <div className="inv_serial_no_container">
                    <span className="inv_serial_no_sub_heading">S.no</span>
                  </div>
                  <div className="inv_item_container">
                    <span className="inv_table_sub_heading">Item</span>
                  </div>
                  <div className="inv_qty_container">
                    <span className="inv_table_sub_heading">Qty</span>
                  </div>
                  <div className="inv_total_price_container">
                    <span className="inv_table_price_sub_heading">Price</span>
                  </div>
                </div>
              </div>

              <div class="inv_horizontal_line"></div>

              <div className="inv_child_container">
                {orderItems.map((items, index) => (
                  <>
                    {items.item_status == "Cancelled" ? null : (
                      <>
                        <div
                          className="inv_cart_container"
                          id={"order" + items.id}
                          key={index}
                          style={{
                            background: backgroundColor++ % 2 == 0 ? "#EAE5E3" : "white",
                          }}
                        >
                          <div className="inv_data_container">
                            <div className="inv_serial_no_container">
                              <span className="inv_serial_no_second_sub_heading">
                                {i++}
                              </span>
                            </div>
                            <div className="inv_item_container">
                              <span className="inv__second_sub_heading">
                                {items.item}&nbsp;({items.serving_size})
                              </span>
                            </div>
                            <div className="inv_qty_container">
                              <span className="inv_qunatity_sub_heading">
                                {items.quantity}
                              </span>
                            </div>
                            <div className="inv_total_price_container">
                              <span className="inv_total_rating_sub_heading">
                                {" "}
                                {rupee_sign} {money(items.price)}
                                {Number(items.complaint_adjustment_amount || 0) > 0 && <small style={{ display: "block" }}>Complaint adjustment: −₹{Number(items.complaint_adjustment_amount).toFixed(2)}</small>}
                              </span>
                            </div>
                          </div>
                        </div>
                      </>
                    )}
                  </>
                ))}

                <div class="inv_horizontal_line"></div>

                <div className="CalculationBoxContainer">
                  <div className="calculationBox">
                    {orders.discount_rupees > 0 ? (
                      <>
                        <div className="calculationLine">
                          <div className="calculationLabel">
                            <div style={{ width: "98%" }}>Sub-Total</div>
                            <div>:</div>{" "}
                          </div>{" "}
                          <div className="calculationText">
                            {rupee_sign}
                            {money(orders.sub_total)}
                          </div>
                        </div>
                        <div className="calculationLine">
                          <div className="calculationLabel">
                            <div style={{ width: "98%" }}>Discount</div>
                            <div>:</div>{" "}
                          </div>{" "}
                          <div className="calculationText">
                            {rupee_sign}
                            {money(orders.discount_rupees)}
                          </div>
                        </div>
                        {orders.loyality_point_price > 0 ? (
                          <>
                            <div className="order-calculation-line">
                              <div className="order-calculation-label">
                                <div style={{ width: "98%" }}>Loyality price</div>
                                <div>:</div>{" "}
                              </div>{" "}
                              <div className="order-calculation-text">
                                {rupee_sign}
                                {money(orders.loyality_point_price)}
                              </div>
                            </div>
                          </>) : null}

                        {orders?.cgst > 0 || orders?.sgst > 0 ? (
                          <div className="calculationLine">
                            <div className="calculationLabel">
                              <div style={{ width: "98%" }}>Total</div>
                              <div>:</div>{" "}
                            </div>{" "}
                            <div className="calculationText">
                              {rupee_sign}
                              {money(orders.total)}
                            </div>
                          </div>
                        ) : null}

                        {orders?.cgst > 0 ? (
                          <div className="calculationLine">
                            <div className="calculationLabel">
                              <div style={{ width: "98%" }}>CGST</div>
                              <div>
                                (
                                {(Math.round((orders.cgst / orders.total) * 100).toFixed(
                                  2
                                ))}
                                %) :
                              </div>{" "}
                            </div>{" "}
                            <div className="calculationText">
                              {rupee_sign}
                              {money(orders.cgst)}
                            </div>
                          </div>
                        ) : null}
                        {orders?.sgst > 0 ? (
                          <div className="calculationLine">
                            <div className="calculationLabel">
                              <div style={{ width: "98%" }}>SGST</div>
                              <div>
                                (
                                {(Math.round((orders.sgst / orders.total) * 100).toFixed(
                                  2
                                ))}
                                %) :
                              </div>{" "}
                            </div>{" "}
                            <div className="calculationText">
                              {rupee_sign}
                              {money(orders.sgst)}
                            </div>
                          </div>
                        ) : null}
                        {orders?.cgst > 0 || orders?.sgst > 0 ? (
                          <div className="breakLine" style={{ width: "98%" }} />
                        ) : null}
                        <div className="calculationLine">
                          <div className="calculationLabel">
                            <div style={{ width: "98%", fontWeight: 600 }}>
                              Grand Total
                            </div>
                            <div>:</div>
                          </div>{" "}
                          <div
                            className="calculationText"
                            style={{ fontWeight: 600 }}
                          >
                            {rupee_sign}
                            {money(orders.final_amount)}
                          </div>
                        </div>
                      </>
                    ) : (
                      <>
                        {orders?.cgst > 0 || orders?.sgst > 0 || orders.loyality_point_price > 0 ? (
                          <>
                            <div className="calculationLine">
                              <div className="calculationLabel">
                                <div style={{ width: "98%" }}>Sub-Total</div>
                                <div>:</div>{" "}
                              </div>{" "}
                              <div className="calculationText">
                                {rupee_sign}
                                {money(orders.sub_total)}
                              </div>
                            </div>

                            {orders.loyality_point_price > 0 ? (
                              <>
                                <div className="order-calculation-line">
                                  <div className="order-calculation-label">
                                    <div style={{ width: "98%" }}>Loyality price</div>
                                    <div>:</div>{" "}
                                  </div>{" "}
                                  <div className="order-calculation-text">
                                    {rupee_sign}
                                    {money(orders.loyality_point_price)}
                                  </div>
                                </div>
                                {orders?.cgst > 0 || orders?.sgst > 0 ?
                                  <div className="order-calculation-line">
                                    <div className="order-calculation-label">
                                      <div style={{ width: "98%" }}>Total</div>
                                      <div>:</div>{" "}
                                    </div>{" "}
                                    <div className="order-calculation-text">
                                      {rupee_sign}
                                      {money(orders.total)}
                                    </div>
                                  </div>
                                  : null}
                              </>) : null}
                          </>
                        ) : null}

                        {orders?.cgst > 0 ? (
                          <div className="calculationLine">
                            <div className="calculationLabel">
                              <div style={{ width: "98%" }}>CGST</div>
                              <div>
                                {orders.loyality_point_price > 0 ?
                                  <>
                                    (
                                    {(
                                      Math.round((orders.cgst / orders.total) *
                                        100
                                      ).toFixed(2))}
                                    %) :
                                  </>
                                  : <>
                                    (
                                    {(
                                      Math.round((orders.cgst / orders.sub_total) *
                                        100
                                      ).toFixed(2))}
                                    %) :
                                  </>}
                              </div>{" "}
                            </div>{" "}
                            <div className="calculationText">
                              {rupee_sign}
                              {money(orders.cgst)}
                            </div>
                          </div>
                        ) : null}
                        {orders?.sgst > 0 ? (
                          <div className="calculationLine">
                            <div className="calculationLabel">
                              <div style={{ width: "98%" }}>SGST</div>
                              <div>
                                {orders.loyality_point_price > 0 ?
                                  <>
                                    (
                                    {(
                                      Math.round((orders.sgst / orders.total) *
                                        100
                                      ).toFixed(2))}
                                    %) :
                                  </>
                                  : <>
                                    (
                                    {(
                                      Math.round((orders.sgst / orders.sub_total) *
                                        100
                                      ).toFixed(2))}
                                    %) :
                                  </>}
                              </div>{" "}
                            </div>{" "}
                            <div className="calculationText">
                              {rupee_sign}
                              {money(orders.sgst)}
                            </div>
                          </div>
                        ) : null}
                        {orders?.cgst > 0 || orders?.sgst > 0 ? (
                          <div className="breakLine" style={{ width: "98%" }} />
                        ) : null}
                        <div className="calculationLine">
                          <div className="calculationLabel">
                            <div style={{ width: "98%", fontWeight: 600 }}>
                              Total
                            </div>
                            <div>:</div>
                          </div>{" "}
                          <div
                            className="calculationText"
                            style={{ fontWeight: 600 }}
                          >
                            {rupee_sign}
                            {money(orders.final_amount)}
                          </div>
                        </div>
                      </>
                    )}
                  </div>
                </div>

              </div>
            </div>

            <div
              style={{
                width: "93%",
                border: "1.5px solid black",
                margin: "0px 10px 0px 10px",
              }}
            ></div>

            <Payment />

          </div>
        </>
      )}
    </>
  );
}

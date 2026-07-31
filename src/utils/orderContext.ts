export function extractOrderContext(toolCalls: any[] = []): { orderId?: string; orderStatus?: string } {
  const orderContext: { orderId?: string; orderStatus?: string } = {};
  for (const call of toolCalls) {
    // create_order and update_order_status always take precedence
    if (call?.name === 'create_order' && call?.result?.success && call?.result?.data?.id) {
      orderContext.orderId = call.result.data.id;
      orderContext.orderStatus = call.result.data.status || orderContext.orderStatus;
    }
    if (call?.name === 'update_order_status' && call?.result?.success && call?.result?.data?.id) {
      orderContext.orderId = call.result.data.id;
      orderContext.orderStatus = call.result.data.status || orderContext.orderStatus;
    }
    // check_order_status only fills in when no order was created/updated this turn
    if (call?.name === 'check_order_status' && call?.result?.success && !orderContext.orderId) {
      const data = call.result.data;
      const order = Array.isArray(data) ? data[0] : data;
      if (order?.id) {
        orderContext.orderId = order.id;
        orderContext.orderStatus = order.status || orderContext.orderStatus;
      }
    }
  }
  return orderContext;
}

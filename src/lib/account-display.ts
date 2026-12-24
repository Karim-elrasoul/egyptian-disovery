const statuses: Record<string, [string, string]> = {
  requested: ["Requested", "تم إرسال الطلب"],
  under_review: ["Under review", "قيد المراجعة"],
  approved_awaiting_payment: ["Awaiting payment", "بانتظار الدفع"],
  confirmed: ["Confirmed", "مؤكد"],
  cancelled: ["Cancelled", "ملغي"],
  paid: ["Paid", "مدفوع"],
  processing: ["Processing", "قيد التجهيز"],
  ready_for_pickup: ["Ready for pickup", "جاهز للاستلام"],
  shipped: ["Shipped", "تم الشحن"],
  delivered: ["Delivered", "تم التوصيل"],
  completed: ["Completed", "مكتمل"],
  rejected: ["Rejected", "مرفوض"],
  withdrawn: ["Withdrawn", "تم سحب الطلب"],
};

export function accountStatus(status: string, ar: boolean) {
  return statuses[status]?.[ar ? 1 : 0] ?? status.replaceAll("_", " ");
}

export function accountDate(value: string, ar: boolean) {
  return new Intl.DateTimeFormat(ar ? "ar-EG-u-nu-latn" : "en-EG", {
    dateStyle: "medium", timeZone: "Africa/Cairo",
  }).format(new Date(value));
}

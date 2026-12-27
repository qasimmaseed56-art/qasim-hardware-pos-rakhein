import type { LabelKey } from "./i18n";

// What each line of the activity log is called on the screen, its group, and whether it is worth a second look.
// Every action written with audit() must be listed here (checked by tests/activity.test.ts).

export const ACTIVITY_GROUPS = ["bills", "customers", "money", "stock", "suppliers", "system"] as const;
export type ActivityGroup = (typeof ACTIVITY_GROUPS)[number];

export const GROUP_LABEL: Record<ActivityGroup, LabelKey> = {
  bills: "actBills", customers: "customers", money: "actMoney", stock: "actStock", suppliers: "suppliers", system: "actSystem",
};

type Info = { group: ActivityGroup; label: readonly [en: string, roman: string, ur: string]; important?: true };
const a = (group: ActivityGroup, en: string, roman: string, ur: string): Info => ({ group, label: [en, roman, ur] });
/** Cancelled, changed or beyond a limit: shown in the "Needs a look" filter. */
const i = (group: ActivityGroup, en: string, roman: string, ur: string): Info => ({ group, label: [en, roman, ur], important: true });

export const ACTIVITY: Record<string, Info> = {
  // Taken from the bills and logins themselves, not from the audit table
  "sale.create": a("bills", "Bill made", "Bill banaya", "بل بنایا"),
  "login.ok": a("system", "Logged in", "Login kiya", "لاگ ان کیا"),
  "login.fail": i("system", "Wrong password at login", "Login par ghalat password", "لاگ ان پر غلط پاس ورڈ"),
  "login.locked": i("system", "Tried to log in while locked", "Band login par koshish", "بند لاگ ان پر کوشش"),

  "unlock.fail": i("system", "Wrong password on the locked screen", "Lock screen par ghalat password", "لاک اسکرین پر غلط پاس ورڈ"),
  "pin.fail": i("system", "Wrong PIN", "Ghalat PIN", "غلط PIN"),
  "approval.fail": i("system", "Wrong Owner password on the Cashier's screen", "Cashier ki screen par Owner ka ghalat password", "کیشیئر کی اسکرین پر مالک کا غلط پاس ورڈ"),

  "sale.cancel": i("bills", "Bill cancelled", "Bill cancel kiya", "بل منسوخ کیا"),
  "sale.edit": i("bills", "Bill edited", "Bill edit kiya", "بل میں ترمیم کی"),
  "sale.return": i("bills", "Goods returned by customer", "Customer se maal wapas liya", "گاہک سے مال واپس لیا"),
  "sale.exchange": a("bills", "Goods exchanged", "Maal badla", "مال تبدیل کیا"),
  "sale.change_price": i("bills", "Price changed on a bill", "Bill par qeemat badli", "بل پر قیمت بدلی"),
  "sale.custom_item": a("bills", "Outside item billed", "Bahar ki cheez bill ki", "باہر کی چیز بل کی"),
  "sale.owner_approved": i("bills", "Owner approved beyond the limit", "Had se zyada, Owner ne ijazat di", "حد سے زیادہ، مالک نے اجازت دی"),
  "sale.negative_stock": i("bills", "Sold with too little stock", "Stock kam hone par becha", "اسٹاک کم ہونے پر بیچا"),
  "sale.offline_negative_stock": i("bills", "Offline bill sold with too little stock", "Offline bill, stock kam tha", "آف لائن بل، اسٹاک کم تھا"),
  "sale.offline_beyond_limit": i("bills", "Offline bill beyond the limit", "Offline bill, had se zyada", "آف لائن بل، حد سے زیادہ"),
  "sale.offline_sync": a("bills", "Offline bill saved", "Offline bill save hua", "آف لائن بل محفوظ ہوا"),
  "sale.hold": a("bills", "Bill put on hold", "Bill hold kiya", "بل ہولڈ کیا"),
  "sale.resume_hold": a("bills", "Held bill opened", "Hold wala bill khola", "ہولڈ والا بل کھولا"),
  "sale.discard_hold": a("bills", "Held bill removed", "Hold wala bill hataya", "ہولڈ والا بل ہٹایا"),
  "quotation.create": a("bills", "Quotation made", "Quotation banai", "کوٹیشن بنائی"),
  "quotation.convert": a("bills", "Quotation turned into a bill", "Quotation ka bill banaya", "کوٹیشن کا بل بنایا"),
  "quotation.cancel": a("bills", "Quotation cancelled", "Quotation cancel ki", "کوٹیشن منسوخ کی"),

  "customer.create": a("customers", "Customer added", "Naya customer", "نیا گاہک"),
  "customer.update": a("customers", "Customer details changed", "Customer ki maloomat badli", "گاہک کی معلومات بدلی"),
  "khata.payment": a("customers", "Udhaar received", "Udhaar wasool kiya", "ادھار وصول کیا"),

  "expense.add": a("money", "Expense added", "Kharcha likha", "خرچہ لکھا"),
  "expense.cancel": i("money", "Expense cancelled", "Kharcha cancel kiya", "خرچہ منسوخ کیا"),
  "day.close": a("money", "Day closed", "Din band kiya", "دن بند کیا"),
  "day.reopen": i("money", "Closed day opened again", "Band din dobara khola", "بند دن دوبارہ کھولا"),

  "product.create": a("stock", "Product added", "Naya product", "نیا پروڈکٹ"),
  "product.update": a("stock", "Product edited", "Product edit kiya", "پروڈکٹ میں ترمیم کی"),
  "product.price_change": i("stock", "Product price changed", "Product ki qeemat badli", "پروڈکٹ کی قیمت بدلی"),
  "product.section_change": a("stock", "Product moved to another section", "Product ka section badla", "پروڈکٹ کا سیکشن بدلا"),
  "product.activate": a("stock", "Product turned on", "Product chalu kiya", "پروڈکٹ چالو کیا"),
  "product.deactivate": i("stock", "Product turned off", "Product band kiya", "پروڈکٹ بند کیا"),
  "product.photo": a("stock", "Product photo changed", "Product ki photo badli", "پروڈکٹ کی تصویر بدلی"),
  "product.import": a("stock", "Products added from Excel", "Excel se products daale", "ایکسل سے پروڈکٹ ڈالے"),
  "stock.adjust": i("stock", "Stock corrected by hand", "Stock haath se badla", "اسٹاک ہاتھ سے بدلا"),
  "label.print": a("stock", "Labels printed", "Label print kiye", "لیبل پرنٹ کیے"),
  "formula.add": a("stock", "Paint formula added", "Paint formula likha", "پینٹ فارمولا لکھا"),
  "formula.update": a("stock", "Paint formula changed", "Paint formula badla", "پینٹ فارمولا بدلا"),
  "formula.delete": i("stock", "Paint formula deleted", "Paint formula mitaya", "پینٹ فارمولا مٹایا"),

  "supplier.create": a("suppliers", "Supplier added", "Naya supplier", "نیا سپلائر"),
  "supplier.update": a("suppliers", "Supplier details changed", "Supplier ki maloomat badli", "سپلائر کی معلومات بدلی"),
  "supplier.payment": a("suppliers", "Supplier paid", "Supplier ko paise diye", "سپلائر کو پیسے دیے"),
  "supplier.refund": a("suppliers", "Money received from supplier", "Supplier se paise wapas liye", "سپلائر سے پیسے واپس لیے"),
  "supplier.return": a("suppliers", "Goods returned to supplier", "Supplier ko maal wapas kiya", "سپلائر کو مال واپس کیا"),
  "purchase.create": a("suppliers", "Purchase written", "Khareedari likhi", "خریداری لکھی"),
  "purchase.receive": a("suppliers", "Goods received", "Maal wasool kiya", "مال وصول کیا"),
  "purchase.cancel": i("suppliers", "Purchase cancelled", "Khareedari cancel ki", "خریداری منسوخ کی"),

  "settings.shop": a("system", "Shop details changed", "Dukaan ki maloomat badli", "دکان کی معلومات بدلی"),
  "settings.cashier_rules": i("system", "Cashier limits changed", "Cashier ki had badli", "کیشیئر کی حد بدلی"),
  "settings.direct_print": i("system", "Print setting changed", "Print ki setting badli", "پرنٹ کی سیٹنگ بدلی"),
  "settings.bill_pdf": a("system", "Bill PDF settings changed", "Bill PDF ki setting badli", "بل PDF کی سیٹنگ بدلی"),
  "user.create": i("system", "New login added", "Naya login banaya", "نیا لاگ ان بنایا"),
  "user.activate": i("system", "Login turned on", "Login chalu kiya", "لاگ ان چالو کیا"),
  "user.deactivate": i("system", "Login turned off", "Login band kiya", "لاگ ان بند کیا"),
  "user.change_password": a("system", "Own password changed", "Apna password badla", "اپنا پاس ورڈ بدلا"),
  "user.set_pin": i("system", "PIN given to a login", "Login ko PIN diya", "لاگ ان کو PIN دیا"),
  "user.remove_pin": a("system", "PIN taken away", "PIN hataya", "PIN ہٹایا"),
  "user.set_password": i("system", "Another login's password changed", "Kisi login ka password badla", "کسی لاگ ان کا پاس ورڈ بدلا"),
  "backup.auto": a("system", "Automatic backup made", "Backup khud bana", "بیک اپ خود بنا"),
  "backup.manual": a("system", "Backup made", "Backup banaya", "بیک اپ بنایا"),
  "backup.before_restore": a("system", "Safety backup made", "Hifazati backup bana", "حفاظتی بیک اپ بنا"),
  "backup.restore": i("system", "Backup restored", "Backup wapas laya gaya", "بیک اپ واپس لایا گیا"),
  "backup.settings": a("system", "Backup settings changed", "Backup ki setting badli", "بیک اپ کی سیٹنگ بدلی"),
  "backup.copies": a("system", "Second backup place changed", "Backup ki doosri jagah badli", "بیک اپ کی دوسری جگہ بدلی"),
  "backup.drive_connect": a("system", "Google Drive connected", "Google Drive joda", "گوگل ڈرائیو جوڑا"),
  "backup.drive_disconnect": i("system", "Google Drive disconnected", "Google Drive hataya", "گوگل ڈرائیو ہٹایا"),
  "backup.excel_download": a("system", "All data downloaded in Excel", "Saara data Excel mein nikala", "سارا ڈیٹا ایکسل میں نکالا"),
  "report.excel_download": a("system", "Report downloaded in Excel", "Report Excel mein nikali", "رپورٹ ایکسل میں نکالی"),
  "import.old_backup": i("system", "Old software's data brought in", "Purane software ka data laya gaya", "پرانے سافٹ ویئر کا ڈیٹا لایا گیا"),
  "dummy.remove": a("system", "Sample data removed", "Misaali data hataya", "مثالی ڈیٹا ہٹایا"),
};

export function activityLabel(action: string, lang: string): string {
  const l = ACTIVITY[action]?.label;
  return l ? l[lang === "roman" ? 1 : lang === "ur" ? 2 : 0] : action;
}

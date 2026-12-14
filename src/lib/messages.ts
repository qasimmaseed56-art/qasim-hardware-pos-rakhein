// Translates the business-rule messages produced on the server (written in Roman Urdu)
// into the user's language. Unknown messages are shown as they are.
import { normLang } from "./i18n";

type Tr = [en: string, ur: string];

const EXACT: Record<string, Tr> = {
  "Is din ki closing ho chuki hai. Owner din dobara khol sakta hai (Din Band page).": ["This day is already closed. The Owner can reopen it (Day Closing page).", "اس دن کی کلوزنگ ہو چکی ہے۔ مالک دن دوبارہ کھول سکتا ہے (دن بند صفحہ)۔"],
  "Is din ki closing pehle hi ho chuki hai.": ["This day is already closed.", "اس دن کی کلوزنگ پہلے ہی ہو چکی ہے۔"],
  "Din kholne ki wajah likhna zaroori hai.": ["A reason is required to reopen the day.", "دن کھولنے کی وجہ لکھنا ضروری ہے۔"],
  "Ye din band nahi hai.": ["This day is not closed.", "یہ دن بند نہیں ہے۔"],
  "Wapsi ke liye koi cheez nahi chuni.": ["No item chosen for return.", "واپسی کے لیے کوئی چیز نہیں چنی۔"],
  "Ye cheez is bill mein nahi hai.": ["This item is not on this bill.", "یہ چیز اس بل میں نہیں ہے۔"],
  "Cancel shuda bill par wapsi nahi ho sakti.": ["A cancelled bill cannot have a return.", "منسوخ بل پر واپسی نہیں ہو سکتی۔"],
  "Is bill par wapsi ho chuki hai, is liye ye cancel nahi ho sakta.": ["This bill has a return, so it cannot be cancelled.", "اس بل پر واپسی ہو چکی ہے، اس لیے یہ منسوخ نہیں ہو سکتا۔"],
  "Ye exchange pehle hi save ho chuka hai.": ["This exchange is already saved.", "یہ تبادلہ پہلے ہی محفوظ ہو چکا ہے۔"],
  "Section sahi nahi hai.": ["Section is not valid.", "سیکشن درست نہیں۔"],
  "Rang ka code sahi nahi hai.": ["Colour code is not valid (use #RRGGBB).", "رنگ کا کوڈ درست نہیں (#RRGGBB لکھیں)۔"],
  "Expiry date sahi nahi hai.": ["Expiry date is not valid.", "ایکسپائری تاریخ درست نہیں۔"],
  "Shade ka code ya naam likhein.": ["Write the shade code or name.", "شیڈ کا کوڈ یا نام لکھیں۔"],
  "Formula likhna zaroori hai.": ["The formula is required.", "فارمولا لکھنا ضروری ہے۔"],
  "Formula nahi mila.": ["Formula not found.", "فارمولا نہیں ملا۔"],
  "Kharche ki qisam sahi nahi hai.": ["Expense type is not valid.", "خرچے کی قسم درست نہیں۔"],
  "\"Doosra\" kharche ke saath note likhein.": ["Write a note for an \"Other\" expense.", "\"دوسرا\" خرچے کے ساتھ نوٹ لکھیں۔"],
  "Cancel karne ki wajah likhna zaroori hai.": ["A reason is required to cancel.", "منسوخ کرنے کی وجہ لکھنا ضروری ہے۔"],
  "Kharcha nahi mila.": ["Expense not found.", "خرچہ نہیں ملا۔"],
  "Ye kharcha pehle hi cancel hai.": ["This expense is already cancelled.", "یہ خرچہ پہلے ہی منسوخ ہے۔"],
  "Password ghalat hai.": ["Wrong password.", "پاس ورڈ غلط ہے۔"],
  "Hold bill nahi mila.": ["Held bill not found.", "روکا ہوا بل نہیں ملا۔"],
  "Bohat se bill hold par hain. Pehle purane hold bill poore ya khatam karein.": ["Too many bills are on hold. Finish or remove old held bills first.", "بہت سے بل روکے ہوئے ہیں۔ پہلے پرانے بل مکمل یا ختم کریں۔"],
  "Customer type sahi nahi hai.": ["Customer type is not valid.", "گاہک کی قسم درست نہیں۔"],
  "Aap apna account band nahi kar sakte.": ["You cannot turn off your own account.", "آپ اپنا اکاؤنٹ بند نہیں کر سکتے۔"],
  "Bill cancel karne ki wajah likhna zaroori hai.": ["A reason is required to cancel a bill.", "بل منسوخ کرنے کی وجہ لکھنا ضروری ہے۔"],
  "Bill cancel nahi ho saka.": ["The bill could not be cancelled.", "بل منسوخ نہیں ہو سکا۔"],
  "Bill mein aik product ab available nahi hai.": ["A product in the bill is no longer available.", "بل میں ایک پروڈکٹ اب دستیاب نہیں۔"],
  "Bill mein koi item nahi hai.": ["The bill has no items.", "بل میں کوئی چیز نہیں۔"],
  "Bill nahi mila.": ["Bill not found.", "بل نہیں ملا۔"],
  "Card/bank/mobile payment bill se zyada nahi ho sakti.": ["Card/bank/mobile payment cannot be more than the bill.", "کارڈ/بینک/موبائل ادائیگی بل سے زیادہ نہیں ہو سکتی۔"],
  "Category zaroori hai.": ["Category is required.", "کیٹیگری ضروری ہے۔"],
  "Customer ka naam zaroori hai.": ["Customer name is required.", "گاہک کا نام ضروری ہے۔"],
  "Customer nahi mila.": ["Customer not found.", "گاہک نہیں ملا۔"],
  "Discount bill se zyada nahi ho sakta.": ["Discount cannot be more than the bill.", "رعایت بل سے زیادہ نہیں ہو سکتی۔"],
  "Discount sahi nahi hai.": ["Discount is not valid.", "رعایت درست نہیں۔"],
  "Due date sahi nahi hai.": ["Due date is not valid.", "آخری تاریخ درست نہیں۔"],
  "Gini hui raqam sahi nahi hai.": ["Counted amount is not valid.", "گنی ہوئی رقم درست نہیں۔"],
  "Is bill ke udhaar ki kuch raqam wapis aa chuki hai. Pehle us payment ko theek karein.": ["Some udhaar on this bill has already been paid back. Fix that payment first.", "اس بل کے ادھار کی کچھ رقم واپس آ چکی ہے۔ پہلے اس ادائیگی کو درست کریں۔"],
  "Is customer ka koi udhaar baqi nahi hai.": ["This customer has no udhaar remaining.", "اس گاہک کا کوئی ادھار باقی نہیں۔"],
  "Kam az kam aik Owner active rehna chahiye.": ["At least one Owner must stay active.", "کم از کم ایک مالک فعال رہنا چاہیے۔"],
  "Kam az kam aik product add karein.": ["Add at least one product.", "کم از کم ایک پروڈکٹ شامل کریں۔"],
  "Naam aur username zaroori hain.": ["Name and username are required.", "نام اور یوزر نیم ضروری ہیں۔"],
  "Naya password dono jagah aik jaisa likhein.": ["Type the same new password in both boxes.", "نیا پاس ورڈ دونوں جگہ ایک جیسا لکھیں۔"],
  "Naya password kam az kam 6 huroof ka ho.": ["New password must be at least 6 characters.", "نیا پاس ورڈ کم از کم 6 حروف کا ہو۔"],
  "Offline bill ka waqt sahi nahi hai.": ["The offline bill's time is not valid.", "آف لائن بل کا وقت درست نہیں۔"],
  "Offline bill ki qeemat sahi nahi hai.": ["The offline bill's price is not valid.", "آف لائن بل کی قیمت درست نہیں۔"],
  "Opening stock sahi nahi hai.": ["Opening stock is not valid.", "ابتدائی اسٹاک درست نہیں۔"],
  "Password kam az kam 6 huroof ka ho.": ["Password must be at least 6 characters.", "پاس ورڈ کم از کم 6 حروف کا ہو۔"],
  "Payment amount sahi nahi hai.": ["Payment amount is not valid.", "ادائیگی کی رقم درست نہیں۔"],
  "Payment method sahi nahi hai.": ["Payment method is not valid.", "ادائیگی کا طریقہ درست نہیں۔"],
  "Product code zaroori hai.": ["Product code is required.", "پروڈکٹ کوڈ ضروری ہے۔"],
  "Product ka naam zaroori hai.": ["Product name is required.", "پروڈکٹ کا نام ضروری ہے۔"],
  "Product nahi mila.": ["Product not found.", "پروڈکٹ نہیں ملا۔"],
  "Purana password ghalat hai.": ["Current password is wrong.", "پرانا پاس ورڈ غلط ہے۔"],
  "Purchase nahi mila.": ["Purchase not found.", "خریداری نہیں ملی۔"],
  "Purchase price sahi nahi hai.": ["Purchase price is not valid.", "خرید کی قیمت درست نہیں۔"],
  "Quantity sahi nahi hai.": ["Quantity is not valid.", "مقدار درست نہیں۔"],
  "Raqam baqi udhaar se zyada hai.": ["Amount is more than the udhaar remaining.", "رقم باقی ادھار سے زیادہ ہے۔"],
  "Raqam sahi likhein.": ["Enter a valid amount.", "درست رقم لکھیں۔"],
  "Raqam sahi nahi hai.": ["Amount is not valid.", "رقم درست نہیں۔"],
  "Raqam supplier ke baqi se zyada hai.": ["Amount is more than what is owed to the supplier.", "رقم سپلائر کے بقایا سے زیادہ ہے۔"],
  "Reorder level sahi nahi hai.": ["Reorder level is not valid.", "ری آرڈر لیول درست نہیں۔"],
  "Role sahi nahi hai.": ["Role is not valid.", "عہدہ درست نہیں۔"],
  "Sirf woh order cancel ho sakta hai jo abhi receive nahi hua.": ["Only an order that has not been received can be cancelled.", "صرف وہ آرڈر منسوخ ہو سکتا ہے جو ابھی وصول نہیں ہوا۔"],
  "Stock minus mein nahi ja sakta.": ["Stock cannot go below zero.", "اسٹاک صفر سے کم نہیں ہو سکتا۔"],
  "Stock tabdeeli ki wajah likhna zaroori hai.": ["A reason is required to change stock.", "اسٹاک تبدیلی کی وجہ لکھنا ضروری ہے۔"],
  "Supplier chunein.": ["Choose a supplier.", "سپلائر چنیں۔"],
  "Supplier ka naam zaroori hai.": ["Supplier name is required.", "سپلائر کا نام ضروری ہے۔"],
  "Supplier nahi mila.": ["Supplier not found.", "سپلائر نہیں ملا۔"],
  "Transaction id missing.": ["Transaction id missing.", "ٹرانزیکشن آئی ڈی موجود نہیں۔"],
  "Udhaar ke liye customer chunna zaroori hai.": ["Choose a customer for udhaar.", "ادھار کے لیے گاہک چننا ضروری ہے۔"],
  "Unit zaroori hai.": ["Unit is required.", "یونٹ ضروری ہے۔"],
  "Wajah likhna zaroori hai.": ["A reason is required.", "وجہ لکھنا ضروری ہے۔"],
  "Wapsi ki wajah likhna zaroori hai.": ["A reason for the return is required.", "واپسی کی وجہ لکھنا ضروری ہے۔"],
  "Yeh bill pehle hi cancel ho chuka hai.": ["This bill is already cancelled.", "یہ بل پہلے ہی منسوخ ہو چکا ہے۔"],
  "Yeh purchase pehle hi receive ya cancel ho chuka hai.": ["This purchase is already received or cancelled.", "یہ خریداری پہلے ہی وصول یا منسوخ ہو چکی ہے۔"],
  "Yeh username pehle se maujood hai.": ["This username already exists.", "یہ یوزر نیم پہلے سے موجود ہے۔"],
  "Username ya password ghalat hai.": ["Wrong username or password.", "یوزر نیم یا پاس ورڈ غلط ہے۔"],
  "File khali hai.": ["The file is empty.", "فائل خالی ہے۔"],
  "Code khali hai": ["Code is empty", "کوڈ خالی ہے"],
  "Naam khali hai": ["Name is empty", "نام خالی ہے"],
  "Category khali hai": ["Category is empty", "کیٹیگری خالی ہے"],
  "Yeh code pehle se maujood hai (overwrite nahi hoga)": ["This code already exists (will not be overwritten)", "یہ کوڈ پہلے سے موجود ہے (تبدیل نہیں ہوگا)"],
  "Yeh code file mein dobara aaya hai": ["This code appears twice in the file", "یہ کوڈ فائل میں دوبارہ آیا ہے"],
  "Yeh barcode pehle se maujood hai": ["This barcode already exists", "یہ بارکوڈ پہلے سے موجود ہے"],
};

// Messages with values inside. $1, $2 are filled from the match.
const PATTERNS: [RegExp, Tr][] = [
  [/^(.+): stock mein sirf (.+) hai\.$/, ["$1: only $2 in stock.", "$1: اسٹاک میں صرف $2 ہے۔"]],
  [/^"(.+)" Paints ka item nahi hai\. Ye Sanitary \/ Hardware \/ Electric bill mein banayein\.$/, ['"$1" is not a Paints item. Bill it in Sanitary / Hardware / Electric.', '"$1" پینٹس کا آئٹم نہیں۔ اسے سینیٹری / ہارڈویئر / الیکٹرک بل میں بنائیں۔']],
  [/^"(.+)" Paints ka item hai\. Ye Paints bill mein banayein\.$/, ['"$1" is a Paints item. Bill it in Paints.', '"$1" پینٹس کا آئٹم ہے۔ اسے پینٹس بل میں بنائیں۔']],
  [/^(.+) sahi nahi hai\.$/, ["$1 is not valid.", "$1 درست نہیں۔"]],
  [/^Code "(.+)" kisi aur product ka hai\.$/, ['Code "$1" belongs to another product.', 'کوڈ "$1" کسی اور پروڈکٹ کا ہے۔']],
  [/^Code "(.+)" pehle se maujood hai\.$/, ['Code "$1" already exists.', 'کوڈ "$1" پہلے سے موجود ہے۔']],
  [/^Unit "(.*)" list mein nahi hai\.?$/, ['Unit "$1" is not in the list.', 'یونٹ "$1" فہرست میں نہیں ہے۔']],
  [/^(.+): zyada se zyada (.+) wapis ho sakte hain\.$/, ["$1: at most $2 can be returned.", "$1: زیادہ سے زیادہ $2 واپس ہو سکتے ہیں۔"]],
  [/^Yeh phone number pehle se "(.+)" ka hai\.$/, ['This phone number already belongs to "$1".', 'یہ فون نمبر پہلے سے "$1" کا ہے۔']],
  [/^Aap ko is kaam ki ijazat nahi hai \((.+)\)\.$/, ["You do not have permission for this ($1).", "آپ کو اس کام کی اجازت نہیں ($1)۔"]],
  [/^Stock kam hai: (.+)$/, ["Not enough stock: $1", "اسٹاک کم ہے: $1"]],
  [/^Yeh columns nahi mile: (.+)$/, ["These columns are missing: $1", "یہ کالم نہیں ملے: $1"]],
  [/^Section "(.*)" sahi nahi hai$/, ['Section "$1" is not valid (use A or paint)', 'سیکشن "$1" درست نہیں (A یا paint لکھیں)']],
  [/^Rang ka code sahi nahi hai$/, ["Colour code is not valid (use #RRGGBB)", "رنگ کا کوڈ درست نہیں (#RRGGBB لکھیں)"]],
  [/^Expiry date sahi nahi hai$/, ["Expiry date is not valid (use YYYY-MM-DD)", "ایکسپائری تاریخ درست نہیں (YYYY-MM-DD لکھیں)"]],
  [/^(.+) khali hai$/, ["$1 is empty", "$1 خالی ہے"]],
  [/^(.+) number nahi hai$/, ["$1 is not a number", "$1 نمبر نہیں ہے"]],
];

export function translateMessage(msg: string, lang: string): string {
  const l = normLang(lang);
  if (l === "roman") return msg;
  const i = l === "en" ? 0 : 1;
  const exact = EXACT[msg];
  if (exact) return exact[i];
  for (const [re, tr] of PATTERNS) {
    const m = msg.match(re);
    if (m) return tr[i].replace(/\$(\d)/g, (_, n) => m[Number(n)] ?? "");
  }
  return msg;
}

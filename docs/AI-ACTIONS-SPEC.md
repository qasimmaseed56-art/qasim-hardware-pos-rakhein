# AI Basic Actions — Phase 3 requirements (owner's own text)

> **Note (final role decision, 16 Dec 2026):** only two roles exist, Owner and Cashier. The Cashier **may** see profit
> and purchase price, but **not** Total Mall, and cannot change prices, adjust stock, do supplier purchases / payments or
> open settings / users / backup. Where the lines below say profit or purchase price is hidden from the Cashier, follow
> `src/lib/permissions.ts` and [README.md](README.md) instead.


> Status: **not built yet — planned for Phase 3, after the current SRS steps** (Paints, backup, reports).
> Given by the shop owner on 14 Dec 2026, to be added to the specification. The text below is kept
> exactly as the owner wrote it. It works together with the original blueprint
> (section 7 "AI Agent and Voice Assistant", section 8 "MCP Server Design") and the new SRS.
>
> Notes for whoever builds it:
> * Read-only questions answer at once; anything that changes money or stock shows the full draft and saves only after "Haan".
> * All AI actions must go through the same server functions and permission checks as the screens (`src/lib/services`, `src/lib/permissions.ts`), never straight to the database.
> * Item 15 (quotation / estimate) and the new SRS FR-22 should be built as a normal screen first, so the AI can use it.

---

```text
AI Basic Actions — Meezan Hardware POS
AI sirf dukaan ke software ke andar ka kaam karega. Dukaan se bahar ke sawal
(mausam, khabar, general baatein) par AI jawab dega:
"Main sirf dukaan ke kaam ke liye hoon."
Rule

1. Sirf poochna hai to AI foran jawab dega.
2. Paise ya stock badalna hai to AI pehle poora kaam dikhayega.
   Owner/Cashier ke "Haan" ke baghair kuch save nahi hoga.
3. Naam ya size milta julta ho to AI khud select nahi karega, poochega.
4. Cashier ko AI se bhi purchase price, profit aur Total Mall nahi milega.
5. Har AI action ka record save hoga: kis ne kaha, AI ne kya samjha,
   kab "Haan" kaha gaya.
6. Urdu, Roman Urdu ya English mein likh kar ya mic se bol kar kaam hoga.
7. Internet band ho to AI band rahega, lekin normal bill phir bhi banega.

A. Bill / Sale

1. Naya bill banana
   * Bolna: "Naya bill banao"
   * AI: New Sale screen khol dega
2. Bill mein product daalna
   * Bolna: "2 tap aur 1 pipe daalo"
   * AI: Dono product bill mein daal kar total dikhayega
3. Quantity badalna
   * Bolna: "Tap 2 ki jagah 3 kar do"
   * AI: Quantity badal kar naya total dikhayega
4. Product hatana
   * Bolna: "Pipe bill se hata do"
   * AI: Product hata kar naya total dikhayega
5. Discount dena
   * Bolna: "Is bill par 300 discount do"
   * AI: Discount laga kar final bill dikhayega
6. Customer select karna
   * Bolna: "Ye bill Ali ke naam par karo"
   * AI: Ali ko bill par laga dega. Naam milta julta ho to poochega
7. Payment lena
   * Bolna: "Cash mein payment lo"
   * AI: Cash payment laga dega
8. Split payment
   * Bolna: "2,000 cash lo, baaki udhaar likho"
   * AI: Cash aur udhaar alag alag laga dega
9. Easypaisa / JazzCash / Card / Bank payment
   * Bolna: "Payment Easypaisa par lo"
   * AI: Wohi payment method laga dega
10. Bill hold karna
   * Bolna: "Bill hold kar do"
   * AI: Bill rok kar save kar dega, baad mein wapas khul jayega
11. Hold bill wapas kholna
   * Bolna: "Hold wala bill kholo"
   * AI: Hold bill saamne le aayega
12. Bill complete karna
   * Bolna: "Bill complete kar do"
   * AI: Poora bill dikha kar "Haan" maangega, phir save karega,
      stock kam hoga aur bill number banega
13. Bill print karna
   * Bolna: "Bill print kar do"
   * AI: Receipt print kar dega. Receipt par cost/profit nahi hoga
14. Purana bill dhundna aur dobara print karna
   * Bolna: "Kal wala Ali ka bill dikhao"
   * AI: Bill dhund kar dikhayega, bolne par dobara print karega
15. Quotation / estimate banana
   * Bolna: "Ali ko estimate bana do, stock kam na ho"
   * AI: Estimate bana dega. Baad mein bolne par bill ban jayega

B. Product aur Stock

16. Stock poochna
   * Bolna: "PVC pipe kitna bacha hai?"
   * AI: Mojooda quantity bata dega
17. Rate poochna
   * Bolna: "Tap ka rate kya hai?"
   * AI: Selling rate bata dega
18. Rate badalna
   * Bolna: "Tap ka rate 2,800 kar do"
   * AI: Purana aur naya rate dikha kar "Haan" maangega
19. Naya product banana
   * Bolna: "Naya product banao"
   * AI: Naam, code, unit, purchase price, selling price aur
      quantity pooch kar product bana dega
20. Product dhundna
   * Bolna: "Teflon tape dhundo"
   * AI: Product saamne le aayega. Spelling ghalat ho tab bhi dhundega
21. Low stock list
   * Bolna: "Kaun sa maal khatam hone wala hai?"
   * AI: Kam stock walay product ki list dikhayega
22. Stock theek karna (sirf Owner)
   * Bolna: "Pipe ka stock 90 kar do, 10 toote thay"
   * AI: Wajah ke saath stock theek karega, record save hoga

C. Customer aur Udhaar

23. Udhaar poochna
   * Bolna: "Ali ka kitna udhaar hai?"
   * AI: Ali ka balance bata dega
24. Udhaar jama karna
   * Bolna: "Ali ne 5,000 jama kar diye"
   * AI: Raqam dikha kar "Haan" maangega, phir khate mein kam karega.
      Raqam sab se purane bill par lagegi
25. Aaj kis se lena hai
   * Bolna: "Aaj kis kis se paise lene hain?"
   * AI: Due date walay customer ki list dikhayega
26. Purane udhaar ki list
   * Bolna: "Sab se purana udhaar kis ka hai?"
   * AI: Purane udhaar walay customer pehle dikhayega
27. Naya customer banana
   * Bolna: "Naya customer banao, naam Ali, number ye hai"
   * AI: Customer bana dega
28. Customer ka khata / statement dikhana
   * Bolna: "Ali ka poora khata dikhao"
   * AI: Saare bill, payment aur balance dikhayega
29. WhatsApp yaad dihani tayyar karna
   * Bolna: "Ali ko udhaar ki yaad dihani tayyar karo"
   * AI: Message tayyar kar dega. Bhejna "Haan" ke baad hoga

D. Supplier aur Purchase

30. Supplier se maal ki entry
   * Bolna: "Supplier se 100 pipe aaye hain, entry karo"
   * AI: Purchase entry bana kar dikhayega. "Haan" par stock barhega
31. Supplier ko kitna dena hai
   * Bolna: "Supplier ko kitna dena hai?"
   * AI: Supplier ka balance bata dega. Sirf Owner ko
32. Supplier ko payment karna
   * Bolna: "Supplier ko 20,000 de diye, likh do"
   * AI: Raqam dikha kar "Haan" maangega, phir balance kam karega
33. Naya supplier banana
   * Bolna: "Naya supplier banao"
   * AI: Naam aur number pooch kar supplier bana dega

E. Kharcha aur Wapsi

34. Kharcha likhna
   * Bolna: "Aaj 500 kharcha likho, chai aur transport"
   * AI: Kharcha save kar dega
35. Customer ki wapsi
   * Bolna: "Customer ye tap wapas kar gaya hai"
   * AI: Wapsi ki entry karega, stock wapas barha dega,
      raqam wapas ya udhaar mein adjust karega
36. Exchange karna
   * Bolna: "Ye tap badal kar dusra de do"
   * AI: Purana aur naya product laga kar farq ka hisaab dikhayega

F. Report aur Din Band Karna

37. Aaj ki sale
   * Bolna: "Aaj kitni sale hui?"
   * AI: Aaj ki total sale bata dega
38. Aaj ka munafa (sirf Owner)
   * Bolna: "Aaj kitna munafa hua?"
   * AI: Sirf Owner ko munafa batayega, Cashier ko nahi
39. Hafta / mahine ki report
   * Bolna: "Is mahine ki report dikhao"
   * AI: Sale, discount, udhaar, kharcha aur munafa dikhayega
40. Pichle mahine se muqabla
   * Bolna: "Pichle mahine se sale zyada hui ya kam?"
   * AI: Dono mahino ka farq bata dega
41. Total Mall (sirf Owner)
   * Bolna: "Total Mall kitna hai?"
   * AI: Sirf Owner ko total batayega:
      har product ki Quantity x Purchase Price ka total
42. Din band karna
   * Bolna: "Din band kar do"
   * AI: Aaj ka khulasa dikhayega — sale, cash, udhaar, kharcha.
      Cash gin kar milane ke baad din band hoga
43. Ghalti ka alert
   * AI khud batayega: bohat zyada discount, stock se zyada sale,
      ya rate purchase price se kam ho to pehle warning dega

G. Screen Kholna aur Madad

44. Koi screen kholna
   * Bolna: "Khata kholo" / "Reports dikhao" / "Products dikhao"
   * AI: Wohi screen khol dega
45. Subah ki summary
   * Bolna: "Aaj ka khulasa batao"
   * AI: Aaj kis se lena hai, kaun sa maal kam hai,
      supplier ko kitna dena hai — teeno bata dega
46. Kaam samjhana
   * Bolna: "Bill kaise banta hai?"
   * AI: Asaan lafzon mein tareeqa bata dega

AI ye nahi karega

* Dukaan se bahar ke sawal ka jawab nahi dega (mausam, khabar waghera)
* "Haan" ke baghair paise ya stock nahi badlega
* Milte julte naam/size mein khud select nahi karega, poochega
* Cashier ko purchase price, profit ya Total Mall nahi batayega
* Khud se rate, quantity ya customer ka naam nahi banayega
* Saved bill delete nahi karega. Ghalti ho to Owner wajah likh kar
  bill cancel karega, record phir bhi rahega
```

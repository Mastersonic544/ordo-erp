# ORDO Advanced Operations

- **Status** · Draft for review
- **Date** · 8 December 2026
- **Base specification** · [ORDO PRD](PRD.md)

ORDO should let a business receive raw materials, manufacture saleable stock, track customer and supplier balances, and issue monthly invoices from the same records used by the register. Owners should be able to open any financial or manufacturing metric and see the records behind it.

## 1. Navigation, settings and stock form

- **Stock → Add item** applies in both modes. Group the existing fields under Item details, Pricing and TVA, and Opening stock. Remove the barcode field. Keep existing barcode assignments and register scanning functional. Use a single column on phones and tablet portrait where space is tight, and two columns when there is room. Keep labels, validation, and Save accessible with the keyboard open and while rotating a tablet. Use the shared form on web, Android and Windows.
- **Settings → Advanced and notifications** groups the owner-only Advanced mode pill with notification preferences. Add a separate **Manufacturing** pill inside Advanced features. Manufacturing appears only when both switches are enabled. Apply workspace switches on Save, across stores and devices. Group notification toggles for low stock, important activity, overdue balances and the morning summary. Distinguish which alerts the business sends from each device’s notification permission. Show delivery status accurately and provide a test alert.
- Build on the pending morning-summary request with a proposed 09:00 business-local schedule. Summarize the previous local day’s sales, collected payments, and important stock or payment activity in the authenticated app. Push prompts the owner to open the summary. Sensitive figures and customer details stay inside ORDO.
- Make the dashboard of each new or expanded section its landing view, with clickable KPI cards and labeled icon actions. Manufacturing sits under Stock. In Advanced mode the owner sees **Customers**, **Devis**, then **Finances**. Keep the current Sales and Overview layouts. Sales changes are confined to the requested advanced payment controls and receipt actions.
- Owners manage settings, manufacturing, finance, customer profiles and invoices. Workers keep their assigned checkout, customer creation and devis permissions. Proposed default for this release is owner-only access to manufacturing, finance and invoices, including their underlying records and exports. Hiding a module removes its navigation and blocks new module writes. Existing records remain available through authorized history and can reappear when re-enabled. Legacy unpaid sales can still be settled through existing authorized workflows.

## 2. Manufacturing · Fabrication

### Receive material

- The Manufacturing home has two labeled primary actions, **Add** and **Manufacture** (**Ajouter** and **Fabriquer**). **Add** opens a stock-style raw-material form with name, category, supplier, store, unit, opening or received quantity, purchase cost per unit and optional low-stock threshold. Receiving more of an existing material creates a dated stock movement.
- Each raw material has a base unit. **kg** accepts up to three decimal places and is stored as whole grams. **Qté** accepts whole units, with a unit label such as *roll* or *piece*. Paper can be managed in kilograms or in rolls as distinct material records. Keep quantities and waste separate by unit. Raw materials stay out of the sale catalog.

### Manufacture finished stock

1. Select the store, then add one or more raw materials already in that store. Show available quantities and enter the **total quantity withdrawn** for each input. Keep distinct variants selectable, such as a coffee shop’s printed wrapper.
2. Enter scrap per material, including zero, in that material’s unit. Show usable quantity as withdrawn minus scrap. Capture an optional scrap reason. For reject counts on the finished product, optionally record rejected units separately from sellable output and from material scrap.
3. Choose the existing finished item or create one inline using the ordinary item details, selling price and TVA. Enter the good output count and review withdrawals, scrap, output and estimated material cost before selecting **Add to stock**.
4. Post an immutable operation with its reference, actor, store and server timestamp. Deduct the total withdrawn once, record the scrap, and add only the good units to normal stock. Save the consumed input cost and cost per good unit on the batch, including scrap cost. Block insufficient stock, duplicate inputs, invalid unit precision, scrap greater than withdrawal and negative values. When the entire run is scrapped, allow a zero-output failure with a reason and confirmed withdrawal.

Use a single authorized transaction for all movements, the operation and owner History. A failed or competing write leaves stock and waste unchanged. A retry uses the same operation reference and can add the finished stock only once.

### Manufacturing dashboard

Show operation count, good output, waste and waste cost. Filter by store, day, month, custom period, material and operation. Waste quantities stay grouped by material or compatible unit, and waste rate is scrap divided by withdrawals in the same unit. Selecting a KPI, chart point or operation opens the supporting movements with the filters applied.

**Example** · Withdraw 10.250 kg of sugar and 2 rolls of the selected printed paper. Record 0.250 kg of sugar scrap and zero rolls scrapped. Post 2,000 sellable packets. Raw stock drops by 10.250 kg and 2 rolls, 2,000 units appear in ordinary stock, and the report shows 0.250 kg of sugar waste for the operation.

## 3. Customers and monthly documents

### Customer dashboard and detail

- Start with store and date filters, active customer count, sales billed, payments collected and open balances. Show buying frequency over time and rank customers with the largest outstanding balances. Selecting a chart segment or KPI opens its filtered records. Show the date basis of each metric, so sales in a period and payments received in that period can be reconciled.
- Selecting a customer opens their profile, charts for buying frequency and spend, amount billed, total paid, open and overdue balances, and a searchable timeline of sales, partial payments, receipts, invoices and quotes. Open a transaction to see its original receipt, payment entries, and the latest receipt. Show buying frequency as the number of completed sales by period. Quotes are excluded from sales and debt totals.
- Add **Matricule fiscal (MF)** to the customer profile. Keep phone, address and other contact inputs on the profile, including optional phone when creating a new customer. Display the invoice action only for an eligible customer with an MF. The authorized issuance path must also verify eligibility.

### Monthly invoice and receipt

- From the customer detail, select a calendar month in the business timezone and preview the customer’s posted sales for the applicable store scope. Include eligible sales even when partially paid. Show source sale references and totals, and provide an itemized A4 preview, print, PDF download and share.
- Offer a separate **Monthly receipt / statement** (**Relevé mensuel des ventes et règlements**) in the same MF customer workflow. It shows each sale and payment with its date, reference and method, as well as opening debt, amounts actually paid, and the closing balance. An unpaid sale is clearly labeled as due. Support print, PDF and share for this document as well.
- Use the attached **BL / FACTURE** image as a layout and field reference. Render the issuing business’s own logo and settings and the selected customer’s information. The example logo, handwritten values, contact and bank information, stamps and signatures are reference content only.

| Invoice area | Required fields |
| --- | --- |
| Issuer header | Logo, legal name, business activity, full address, bank account reference (CCB/RIB), issuer MF, telephone and email |
| Identification | Document title, unique invoice number, issue city and date, billing month |
| Customer block | Customer legal name, full billing address and MF |
| Line table | **Qté**, **Désignation**, **PU HTVA**, **Total HTVA** |
| Totals block | **Total H.T.**, **FODEC**, **T.V.A.**, **Timbre**, **Total T.T.C.** |
| Footer | Total in words in French, including dinars and millimes as applicable, and signature area |

- Add missing issuer fields to Business settings and show what is missing before issue. Keep the invoice totals fields on the template. Populate charges from the business’s applicable tax settings and stored sale tax data. Verify current requirements with authoritative Tunisian sources and confirm the business’s applicable treatment before fiscal use. The sample figures do not define rates, exemptions, rounding or when FODEC or stamp duty applies.
- Save the issuing details, customer details, source sale IDs, line amounts and tax totals as an issued snapshot. Reopening or printing uses that snapshot. Prevent the same sales from being invoiced twice, even when users retry or overlap store scopes. Preserve previously issued documents and use a linked correction workflow if changes are needed. An invoice references existing sales and does not post revenue or adjust stock again. Test page breaks and repeated column headings for long monthly invoices.

## 4. Advanced payments and receipts

- In Advanced checkout, replace the standalone phone input with **Mode de paiement**. Use **Espèces** (Cash), **Chèque** (Cheque), **Traite** (Bill of exchange) and **Virement bancaire** (Bank transfer). Apply the same choices for later payments. Keep payment method separate from settlement status. A zero deposit leaves the amount due open. A quote may list a proposed deposit without posting a payment.
- On an open receipt, replace **Record cash payment** with **Edit payment** (**Modifier le paiement**). Open the same action from the customer timeline or Finance. The form shows total, confirmed payments, pending payments and remaining balance. Enter the new amount tendered and method, then preview the amount applied, change and new balance.
- Each deposit appends an entry to the original sale. For cash, apply the smaller of the tendered amount and the current balance. Display cash change as the difference and exclude change from revenue and collections. For other methods, show any excess before saving and require a corrected amount. Where applicable capture the cheque, draft or transfer reference and due date. Track uncleared instruments separately and reflect confirmed funds in cash collected only when cleared.
- Save each payment and its receipt revision together. Preserve all prior receipts with their original dates and amounts. Give the new receipt its own timestamp and version, link back to the original sale and show the latest payment, cumulative paid and balance. Verify the current balance during the write. Prevent duplicate payment submissions and simultaneous workers from over-collecting. Record payment, clearance and receipt changes in History.
- Default overdue trigger is an open balance at 10 calendar days from the agreed due date. When no due date is supplied, use 10 calendar days from the sale date for the first alert. Keep the original aging date when a customer makes a partial payment. Notify the owner once when a balance crosses the threshold, expose the alert in History, and link to the open receipt after sign-in. Stop reminders when the balance is fully settled. Push text stays generic on the lock screen.

**Example** · A 100.000 TND sale has an initial 30.000 TND deposit. The next 20.000 TND payment creates a new receipt showing 50.000 TND still due. If the customer then hands over 60.000 TND in cash, show 10.000 TND in change, apply 50.000 TND, and issue a further receipt showing a zero balance. All three receipt versions remain accessible.

## 5. Finances

- Show invoiced sales, confirmed collections, pending instruments, customer receivables, overdue receivables and supplier payables. Provide date and store filters with clear labels. Period activity uses transaction dates. Balance KPIs use the outstanding amounts as of the selected end date. Every KPI, chart segment or ranking opens the reconciled records behind it.
- Rank customers by **largest outstanding balance** and separately by **oldest open balance**. Show amount, age, last payment and the oldest open receipt. Selecting a row opens the customer profile and their open transactions. Provide a parallel breakdown of **what the business owes** by supplier and due date.
- Add the minimum supplier payable workflow needed to support those totals. Enter a supplier bill, store, reference, billed amount and due date, link a stock receipt if applicable, and record one or more outgoing payments. Show the supplier’s bills, payments and balance when selected. Stock entries and purchase costs do not automatically create debts. Keep bank transfers and instruments awaiting clearance visible in separate views. Finances is a receivables and payables workspace rather than a new general ledger.

## 6. Acceptance and release

| Scenario | Pass condition |
| --- | --- |
| Responsive stock form | No barcode input and no horizontal overflow on phone, tablet portrait or landscape, and Windows. Existing scanner assignments still work. |
| Module settings | Saved switches apply across devices and store scopes. Simple mode hides Advanced navigation. Worker direct links and writes respect access grants. |
| Manufacturing | Mixed-unit example posts exact deductions, output and waste. Retry and concurrent stock use cannot duplicate or overdraw a movement. Changing date, store or operation reconciles the dashboard and drill-down. |
| Customer profile | Store-scoped aggregate and customer charts reconcile with their source records. The detail view exposes the complete transaction and receipt timeline for authorized users. |
| Monthly documents | Customers without MF cannot issue. One MF customer with a long transaction list produces a paginated invoice and monthly statement. All reference fields print, figures reconcile, and duplicate issuance is rejected. |
| Partial payments | Several deposits and a cash overpayment reconcile to the correct balance and change. Original receipts remain accessible. Pending instruments and overdue reminders behave as specified. |
| Finance | Customer and supplier drill-downs reconcile with KPIs. Issuing an invoice cannot double-count sales. Supplier debt decreases only when a supplier payment is applied. |
| Platform review | Use synthetic demo data across stores and dates. Verify both roles, ledger and access tests, print and PDF output, notification permissions and delivery, and cross-device settings on web, Windows and Android. |

Review order is the stock form and settings, payment ledger and receipt history, customer and finance dashboards, monthly documents, then manufacturing. Confirm the proposed reminder schedule, instrument clearance behavior, issuer configuration and tax treatment during review. This PRD awaits approval before any update to the installed Windows app, Cloudflare site or Android phone.

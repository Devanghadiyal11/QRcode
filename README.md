# MoneyTrack — Personal Lending Tracker & UPI QR Generator

A lightweight web app to track money you **lent** or **borrowed**, log partial repayments into a separate **Payments** sheet, generate scannable **UPI payment QR codes** pre-filled with the exact remaining balance, and send **WhatsApp reminders** — all synced two-way with **Google Sheets** using **Google Apps Script**.

- **Live App (Cloudflare):** https://moneytrack.devanghadiyal1012.workers.dev
- **Repository:** https://github.com/Devanghadiyal11/QRcode

---

## Features

- **Full CRUD Ledger:** Add, edit, delete, search (by name, phone, or note), and filter records (`All`, `Lent`, `Borrowed`, `Unpaid`, `Overdue`, `Paid`).
- **Two-Way Google Sheets Sync:** Uses Google Apps Script Web App (`doGet` / `doPost`) with `localStorage` fallback for offline viewing.
- **Separate Payment History Log:** Every partial or full payment recorded via **+ Payment** appends a row with an auto-incrementing ID (`PAY-001`, `PAY-002`, ...) to the **`Payments`** tab (with Date, Method, and Note) and updates the **`Lending Tracker`** balance and status automatically.
- **Auto Status Tracking:** Automatically classifies entries as `Pending`, `Partial`, `Overdue`, or `Paid` based on paid amount and due date.
- **Dynamic UPI QR Codes:** Generates a standard `upi://pay` QR code with your UPI ID, payee name, exact remaining balance, and transaction note — downloadable as a PNG or copyable as a link.
- **One-Click WhatsApp Reminders:** Opens WhatsApp with a pre-filled reminder message containing the person's phone number, pending amount, and your UPI ID.
- **Mobile-Friendly Dashboard:** Features an Overall Net Balance card, KPI breakdown (`Money to Receive`, `Money to Pay`, `Pending Items`, `Overdue Items`), progress bars, toast notifications, and Lucide icons styled with Tailwind CSS.

---

## How It Works

1. **Initial Load (`doGet`):** When you open MoneyTrack, `app.js` fetches your records and payment history from the deployed Google Apps Script Web App URL and caches them in `localStorage` so the app remains readable offline.
2. **Adding / Editing / Deleting Entries (`doPost`):**
   - Changes update the UI immediately (optimistic update) and send a `POST` request (`action: "add" | "update" | "delete"`) to `Code.gs`.
   - The app waits briefly and refreshes from Google Sheets to confirm the synced state.
3. **Recording a Payment (`action: "addPayment"`):**
   - Clicking **+ Payment** opens the payment modal where you enter the **Amount**, **Date**, **Method** (`UPI`, `Cash`, `Bank Transfer`, `Card`), and an optional **Note**.
   - `Code.gs` auto-generates the next sequential ID (e.g., `PAY-001`), appends the row to **`Payments!B5:H5+`**, and updates the **`Paid`** and **`Status`** columns on the matching entry in **`Lending Tracker`**.
4. **UPI QR & Reminders:** Clicking **UPI** on any unpaid card builds a `upi://pay?pa=...&pn=...&am=...&cu=INR&tn=...` link using the remaining balance, renders a scannable QR code via `qrcodejs`, and prepares a one-tap `https://wa.me/...` reminder link.

---

## Tech Stack

- **Frontend:** HTML5, Tailwind CSS (CDN), Vanilla JavaScript (`app.js`)
- **Libraries:** `qrcodejs` (QR code generation), `lucide` (icons), Google Fonts (`Inter`)
- **Backend / Database:** Google Sheets + Google Apps Script Web App (`Code.gs` JSON API)
- **Hosting:** Cloudflare Workers with Static Assets (`moneytrack.devanghadiyal1012.workers.dev`)

---

## Project Structure

```text
QRcode/
├── index.html       # UI layout, Tailwind config, modals & styling
├── app.js           # State management, Sheets sync, UPI QR & WhatsApp logic
├── wrangler.jsonc   # Cloudflare Workers static asset configuration
└── README.md        # Documentation & setup guide

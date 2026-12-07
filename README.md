# Safari booking and bank-transfer flow

Safari package pages collect a booking request, then staff confirm availability
and the final quote. Staff send the client bank transfer instructions for a 30%
deposit. No payment is taken online or when a client first submits a request.
The booking is marked deposit-paid only after a staff member checks the transfer
and records it in the staff portal.

## Staff booking portal

The private portal is at `/admin.html`. It uses Supabase email sign-in and
authorizes only `info@eaglepamexpeditionsandtravel.com`. The allowlist is fixed
server-side; environment variables cannot grant another address access.

1. Create a Supabase project and run [`supabase/schema.sql`](./supabase/schema.sql)
   in its SQL editor.
2. In Supabase Auth, invite `info@eaglepamexpeditionsandtravel.com` as a user.
   Do not invite other addresses for this portal, and disable public sign-ups.
3. Add the production and preview portal URLs (for example,
   `https://your-domain.example/admin.html`) to Supabase's allowed redirect URLs.
4. Configure these Vercel environment variables for the deployments that need
   the portal:
   - `SUPABASE_URL`: project URL
   - `SUPABASE_ANON_KEY`: project public/anon key
   - `SUPABASE_SERVICE_ROLE_KEY`: server-only service role key

Never expose or commit `SUPABASE_SERVICE_ROLE_KEY`. Row-level security is enabled
on booking records; browser clients do not have direct table access.

## Staff workflow

1. A client submits the booking request; it appears in the portal and staff are
   emailed when SMTP is configured.
2. Staff check availability, enter the final amount and currency, and provide
   the correct bank transfer instructions. The portal calculates the 30%
   deposit and emails the confirmed quote and payment instructions to the client.
3. After checking the bank statement, staff click **Mark 30% deposit received**.
   The portal records the staff member and timestamp with the paid status and
   sends a confirmation email to the client when SMTP is available.

The portal does not verify bank transfers automatically. Staff must check the
incoming funds before using the paid action. Bank details are entered by staff
when confirming a quote; no account details are hard-coded into the website.

## Enquiries and itinerary workspace

The staff portal also has an **Enquiries & Itineraries** section for reviewing
customer enquiries and adding requests received by WhatsApp, telephone, email,
or other channels. Customer details and original messages are stored in the
private `customer_enquiries` table and are only returned by authenticated staff
API handlers. Duplicate enquiries are detected from the contact, destination,
dates, message, or a provider message ID.

After applying `supabase/schema.sql`, run
[`supabase/migrations/202612070001_enquiries_itineraries.sql`](./supabase/migrations/202612070001_enquiries_itineraries.sql)
in the Supabase SQL editor. The migration creates private package, enquiry,
itinerary-version, and proposal tables, a private PDF bucket and 25 package
review records derived from the public listing cards. The seed records remain
excluded from AI until staff checks each package page and completes the source
facts in the **Safari package facts** portal.

The dashboard uses the existing `SUPABASE_URL`, `SUPABASE_ANON_KEY`, and
server-only `SUPABASE_SERVICE_ROLE_KEY` settings. Do not expose the service role
key in browser code. Run `npm test` for the enquiry validation and duplicate
detection checks.

### Import enquiries from Zoho Mail

The **Import from mailbox** action is visible to signed-in staff only after the
server confirms that mailbox settings are present. Create a Zoho server-based
OAuth client and authorize the `ZohoMail.messages.READ` scope. Configure these
server-only Vercel environment variables:

- `ZOHO_CLIENT_ID`, `ZOHO_CLIENT_SECRET`, and `ZOHO_REFRESH_TOKEN`
- `ZOHO_ACCOUNT_ID` and `ZOHO_INBOX_FOLDER_ID` for the mailbox and Inbox folder
- Optional regional endpoints: `ZOHO_MAIL_API_URL` (default
  `https://mail.zoho.com`) and `ZOHO_ACCOUNTS_URL` (default
  `https://accounts.zoho.com`)

Use the Zoho Mail Accounts and Folders APIs to look up the account and Inbox
folder IDs. The import reads at most 20 recent Inbox messages per click, does
not modify mailbox messages, skips messages without a customer email or phone,
and saves imported records as **New** for staff review. Message IDs prevent
re-importing the same email. Extraction is intentionally conservative; staff
should verify all fields and fill missing details before preparing an itinerary.
Keep the OAuth credentials and refresh token out of frontend code and source
control. Zoho regional accounts must use matching Mail API and Accounts URLs.

### AI itinerary drafts

Stage 4 adds a staff-only **Generate AI Itinerary** action for enquiries marked
**Ready for itinerary**. Add `OPENAI_API_KEY` to Vercel as a server-only
environment variable; optionally set `OPENAI_MODEL` to an account-enabled model.
The API uses the Responses API with a strict JSON schema and does not store
responses with OpenAI. Generation is disabled until there are active safari
package records with `needs_staff_review = false`. It creates a private draft
version; it never confirms accommodation, availability, or a booking and never
sets a final total price. Staff must check the package facts, missing-information
notes, currency, and final quote before a proposal is sent.

Staff can edit each itinerary version, regenerate the introduction, overview, or
a day section, and preview/print the branded proposal. Use the browser print
dialog's **Save as PDF** option, then upload that PDF from the editor. Files are
stored in the private `safari-proposals` Supabase Storage bucket created by the
migration. Portal-generated download links expire after seven days. Email
sharing uses the existing `RESEND_API_KEY` configuration and requires an
explicit staff approval click. WhatsApp sharing opens a prefilled message; staff
confirm after sending to record the sent timestamp. No proposal is sent by AI.

## Enquiry email

Booking requests are saved to the staff portal and emailed to
`info@eaglepamexpeditionsandtravel.com`. The Contact page also posts to
`/api/enquiry`. Configure these Vercel variables for email notifications:

- `RESEND_API_KEY`: server-only Resend API key
- `ENQUIRY_FROM`: verified sender address (optional; defaults to the Eagle Pam
  enquiries address)
- `ENQUIRY_TO`: optional recipient override; defaults to
  `info@eaglepamexpeditionsandtravel.com`

If booking email notifications are temporarily unavailable, saved requests
remain visible in the staff portal. Redeploy after changing Vercel environment
variables.

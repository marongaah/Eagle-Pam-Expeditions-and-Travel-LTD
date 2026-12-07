# Eagle Pam Expeditions & Travel

Static HTML, CSS, and JavaScript website deployed on Vercel. Customer contact
enquiries are delivered to the safari team through `/api/enquiry`; package
booking requests are delivered through `/api/booking-requests`. Both endpoints
use Resend for email and do not require a staff portal or Supabase.

## Email configuration

Configure these Vercel environment variables for production and preview
deployments that should send enquiries:

- `RESEND_API_KEY`: server-only Resend API key
- `ENQUIRY_FROM`: verified sender address (optional; defaults to the Eagle Pam
  enquiries address)
- `ENQUIRY_TO`: recipient override (optional; defaults to
  `info@eaglepamexpeditionsandtravel.com`)

Keep API keys out of frontend code and source control. Redeploy after changing
Vercel environment variables. If email is not configured, enquiry submissions
return an error and ask the visitor to try again later.

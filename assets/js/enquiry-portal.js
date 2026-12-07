(() => {
    const panel = document.getElementById("enquiriesPortalPanel");
    if (!panel) return;

    const enquiryList = document.getElementById("enquiryList");
    const emptyState = document.getElementById("enquiryEmpty");
    const statusText = document.getElementById("enquiryPortalStatus");
    const dialog = document.getElementById("enquiryEditorDialog");
    const form = document.getElementById("enquiryEditorForm");
    const generateButton = document.getElementById("enquiryGenerateItinerary");
    const itineraryDialog = document.getElementById("itineraryEditorDialog");
    const itineraryForm = document.getElementById("itineraryEditorForm");
    const itineraryDays = document.getElementById("itineraryDaysEditor");
    const itineraryQuoteLines = document.getElementById("itineraryQuoteLines");
    const packageReferences = document.getElementById("itineraryPackageReferences");
    const packageDialog = document.getElementById("packageCatalogDialog");
    const packageList = document.getElementById("packageCatalogList");
    const packageForm = document.getElementById("packageCatalogForm");
    let currentItineraryContent = null;
    let currentItineraryCustomer = null;
    let itineraryDirty = false;
    let currentProposalId = "";
    let safariPackages = [];
    const search = document.getElementById("enquirySearch");
    const statusFilter = document.getElementById("enquiryStatusFilter");
    const emailImportButton = document.getElementById("enquiryImportEmail");
    const metrics = ["newEnquiries", "awaitingAttention", "itinerariesPreparing", "proposalsSent", "confirmedBookings", "declinedProposals"];
    let enquiries = [];
    let loaded = false;
    let loading = false;

    async function checkMailboxImport() {
        try {
            const result = await request("/api/admin/email-import");
            emailImportButton.hidden = !result.configured;
        } catch {
            emailImportButton.hidden = true;
        }
    }

    function getToken() {
        return sessionStorage.getItem("eaglePamStaffAccessToken") || "";
    }

    function setStatus(message, success = false) {
        statusText.textContent = message;
        statusText.classList.toggle("is-success", success);
    }

    function packageStatus(message) {
        document.getElementById("packageCatalogStatus").textContent = message;
    }

    function renderPackageList() {
        packageList.replaceChildren();
        for (const item of safariPackages) {
            const button = document.createElement("button");
            button.className = "package-catalog-item";
            button.type = "button";
            button.dataset.packageId = item.id;
            if (item.id === packageForm.elements.namedItem("id").value) button.classList.add("is-selected");
            const name = document.createElement("strong");
            name.textContent = item.name;
            const meta = document.createElement("span");
            meta.textContent = `${item.duration_days || "?"} days · ${item.needs_staff_review ? "Staff review required" : "AI enabled"}${item.active ? "" : " · Inactive"}`;
            button.append(name, meta);
            packageList.append(button);
        }
    }

    function selectPackage(item) {
        if (!item) return;
        packageForm.elements.namedItem("id").value = item.id;
        packageForm.elements.namedItem("name").value = item.name || "";
        packageForm.elements.namedItem("destination").value = item.destination || "";
        packageForm.elements.namedItem("durationDays").value = item.duration_days ?? "";
        packageForm.elements.namedItem("priceFrom").value = item.price_from ?? "";
        packageForm.elements.namedItem("currency").value = item.currency || "";
        packageForm.elements.namedItem("accommodationOptions").value = (item.accommodation_options || []).map((value) => typeof value === "string" ? value : JSON.stringify(value)).join("\n");
        packageForm.elements.namedItem("activities").value = (item.activities || []).map((value) => typeof value === "string" ? value : JSON.stringify(value)).join("\n");
        packageForm.elements.namedItem("inclusions").value = (item.inclusions || []).map((value) => typeof value === "string" ? value : JSON.stringify(value)).join("\n");
        packageForm.elements.namedItem("exclusions").value = (item.exclusions || []).map((value) => typeof value === "string" ? value : JSON.stringify(value)).join("\n");
        packageForm.elements.namedItem("images").value = (item.images || []).map((value) => typeof value === "string" ? value : JSON.stringify(value)).join("\n");
        packageForm.elements.namedItem("transportDetails").value = item.transport_details || "";
        packageForm.elements.namedItem("active").checked = Boolean(item.active);
        packageForm.elements.namedItem("needsStaffReview").checked = Boolean(item.needs_staff_review);
        document.getElementById("packageSourcePath").textContent = `Source page: ${item.source_path || "Not recorded"}`;
        renderPackageList();
    }

    async function loadPackages() {
        packageStatus("Loading the package fact review queue…");
        const data = await request("/api/admin/packages");
        safariPackages = data.packages || [];
        renderPackageList();
        if (safariPackages.length) selectPackage(safariPackages[0]);
        packageStatus(`${safariPackages.length} packages loaded. Check each source page before enabling AI use.`);
    }

    async function readResponse(response) {
        const text = await response.text();
        let data;
        try {
            data = text ? JSON.parse(text) : {};
        } catch {
            throw new Error("The server returned an unreadable response.");
        }
        if (!response.ok) {
            const error = new Error(data.error || "The request could not be completed.");
            error.duplicate = data.duplicate || null;
            throw error;
        }
        return data;
    }

    async function request(path, options = {}) {
        const token = getToken();
        if (!token) throw new Error("Sign in to the staff portal to view enquiries.");
        return readResponse(await fetch(path, {
            ...options,
            headers: {
                Authorization: `Bearer ${token}`,
                ...(options.headers || {})
            }
        }));
    }

    function addMeta(container, label, value) {
        const span = document.createElement("span");
        span.textContent = `${label}: ${value || "Not provided"}`;
        container.append(span);
    }

    function formatDate(value) {
        if (!value) return "Flexible dates";
        const date = new Date(`${value}T00:00:00`);
        return Number.isNaN(date.getTime()) ? value : new Intl.DateTimeFormat("en", { dateStyle: "medium" }).format(date);
    }

    function render() {
        const query = search.value.trim().toLowerCase();
        const status = statusFilter.value;
        const visible = enquiries.filter((enquiry) => {
            if (status !== "all" && enquiry.status !== status) return false;
            if (!query) return true;
            return [enquiry.name, enquiry.email, enquiry.phone, enquiry.destination, enquiry.country]
                .some((value) => String(value || "").toLowerCase().includes(query));
        });

        enquiryList.replaceChildren();
        for (const enquiry of visible) {
            const card = document.createElement("article");
            card.className = "enquiry-row";
            const heading = document.createElement("div");
            heading.className = "enquiry-row-heading";
            const title = document.createElement("h3");
            title.textContent = enquiry.name || enquiry.email || enquiry.phone || "Unnamed customer";
            const pill = document.createElement("span");
            pill.className = "enquiry-status-pill";
            pill.textContent = (enquiry.status || "new").replaceAll("_", " ");
            heading.append(title, pill);

            const meta = document.createElement("div");
            meta.className = "enquiry-row-meta";
            addMeta(meta, "Destination", enquiry.destination);
            addMeta(meta, "Travel", `${formatDate(enquiry.travel_start_date)}${enquiry.travel_end_date ? ` – ${formatDate(enquiry.travel_end_date)}` : ""}`);
            addMeta(meta, "Source", enquiry.source);
            addMeta(meta, "Received", new Intl.DateTimeFormat("en", { dateStyle: "medium" }).format(new Date(enquiry.created_at)));

            const contact = document.createElement("div");
            contact.className = "enquiry-row-meta";
            addMeta(contact, "Email", enquiry.email);
            addMeta(contact, "Telephone", enquiry.phone);

            card.append(heading, meta, contact);
            const original = enquiry.original_message || enquiry.special_requests;
            if (original) {
                const preview = document.createElement("p");
                preview.className = "enquiry-row-preview";
                preview.textContent = original.length > 360 ? `${original.slice(0, 357)}…` : original;
                card.append(preview);
            }

            const actions = document.createElement("div");
            actions.className = "enquiry-row-actions";
            const edit = document.createElement("button");
            edit.className = "enquiry-small-button";
            edit.type = "button";
            edit.dataset.enquiryEdit = enquiry.id;
            edit.textContent = "View original & edit";
            actions.append(edit);
            if (enquiry.status === "ready") {
                const openItinerary = document.createElement("button");
                openItinerary.className = "enquiry-small-button";
                openItinerary.type = "button";
                openItinerary.dataset.enquiryItinerary = enquiry.id;
                openItinerary.textContent = "Open itinerary draft";
                actions.append(openItinerary);
            }
            card.append(actions);
            enquiryList.append(card);
        }
        emptyState.hidden = visible.length > 0;
    }

    function renderCounts(counts = {}) {
        for (const key of metrics) {
            const target = panel.querySelector(`[data-enquiry-metric="${key}"]`);
            target.textContent = Number.isFinite(Number(counts[key])) ? String(counts[key]) : "0";
        }
    }

    async function loadData(force = false) {
        if (loading || (loaded && !force)) return;
        loading = true;
        setStatus("Loading enquiries…");
        try {
            const [enquiryData, dashboardData] = await Promise.all([
                request("/api/admin/enquiries"),
                request("/api/admin/dashboard")
            ]);
            enquiries = enquiryData.enquiries || [];
            renderCounts(dashboardData.counts || {});
            render();
            loaded = true;
            setStatus(`Showing ${enquiries.length} recent enquiries.`, true);
            await checkMailboxImport();
        } catch (error) {
            setStatus(error.message);
        } finally {
            loading = false;
        }
    }

    function fillForm(enquiry = null) {
        form.reset();
        form.elements.namedItem("id").value = enquiry?.id || "";
        generateButton.hidden = !enquiry || enquiry.status !== "ready";
        form.elements.namedItem("sourceExternalId").value = enquiry?.source_external_id || "";
        form.elements.namedItem("name").value = enquiry?.name || "";
        form.elements.namedItem("email").value = enquiry?.email || "";
        form.elements.namedItem("phone").value = enquiry?.phone || "";
        form.elements.namedItem("country").value = enquiry?.country || "";
        form.elements.namedItem("destination").value = enquiry?.destination || "";
        form.elements.namedItem("travelStartDate").value = enquiry?.travel_start_date || "";
        form.elements.namedItem("travelEndDate").value = enquiry?.travel_end_date || "";
        form.elements.namedItem("datesFlexible").checked = Boolean(enquiry?.dates_flexible);
        form.elements.namedItem("adults").value = enquiry?.adults ?? "";
        form.elements.namedItem("children").value = enquiry?.children ?? "";
        form.elements.namedItem("budgetAmount").value = enquiry?.budget_amount ?? "";
        form.elements.namedItem("budgetCurrency").value = enquiry?.budget_currency || "";
        form.elements.namedItem("accommodationPreference").value = enquiry?.accommodation_preference || "";
        form.elements.namedItem("safariInterests").value = (enquiry?.safari_interests || []).join(", ");
        form.elements.namedItem("specialRequests").value = enquiry?.special_requests || "";
        form.elements.namedItem("originalMessage").value = enquiry?.original_message || "";
        form.elements.namedItem("originalMessage").readOnly = Boolean(enquiry?.id);
        form.elements.namedItem("source").value = enquiry?.source || "whatsapp";
        form.elements.namedItem("status").value = enquiry?.status || "new";
        document.getElementById("enquiryEditorTitle").textContent = enquiry ? "Review enquiry" : "Add customer enquiry";
        document.getElementById("enquiryEditorIntro").textContent = enquiry
            ? "Review the customer’s original message and update their trip details."
            : "Record a request received through WhatsApp, telephone, email, or another channel.";
        dialog.showModal();
    }

    function makeField(labelText, key, value, multiline = false) {
        const label = document.createElement("label");
        label.className = "enquiry-form-field";
        label.append(document.createTextNode(labelText));
        const control = document.createElement(multiline ? "textarea" : "input");
        if (!multiline) control.type = "text";
        control.dataset.dayKey = key;
        control.value = value || "";
        label.append(control);
        return label;
    }

    function renderDayCards(days = []) {
        itineraryDays.replaceChildren();
        const safeDays = days.length ? days : [{ title: "", destination: "", description: "", activities: [], accommodation: "", transport: "", meals: "" }];
        for (const day of safeDays) {
            const card = document.createElement("article");
            card.className = "itinerary-day-card";
            const heading = document.createElement("div");
            heading.className = "itinerary-day-heading";
            const title = document.createElement("h4");
            title.textContent = "Day";
            const controls = document.createElement("div");
            controls.className = "itinerary-day-controls";
            for (const [action, label, glyph] of [["regenerate", "Regenerate this day with AI", "AI"], ["up", "Move day up", "↑"], ["down", "Move day down", "↓"], ["remove", "Remove day", "×"]]) {
                const button = document.createElement("button");
                button.type = "button";
                button.dataset.dayAction = action;
                button.setAttribute("aria-label", label);
                button.textContent = glyph;
                controls.append(button);
            }
            heading.append(title, controls);
            const fields = document.createElement("div");
            fields.className = "itinerary-day-grid";
            fields.append(
                makeField("Day title", "title", day.title), makeField("Destination", "destination", day.destination),
                makeField("Description", "description", day.description, true),
                makeField("Activities (one per line)", "activities", (day.activities || []).join("\n"), true),
                makeField("Accommodation", "accommodation", day.accommodation), makeField("Transport", "transport", day.transport),
                makeField("Meals", "meals", day.meals)
            );
            card.append(heading, fields);
            itineraryDays.append(card);
        }
        refreshDayHeadings();
    }

    function refreshDayHeadings() {
        [...itineraryDays.children].forEach((card, index) => { card.querySelector("h4").textContent = `Day ${index + 1}`; });
    }

    function readDayCards() {
        return [...itineraryDays.querySelectorAll(".itinerary-day-card")].map((card, index) => {
            const value = (key) => card.querySelector(`[data-day-key="${key}"]`).value.trim();
            return {
                day: index + 1,
                title: value("title"), destination: value("destination"), description: value("description"),
                activities: value("activities").split("\n").map((item) => item.trim()).filter(Boolean),
                accommodation: value("accommodation"), transport: value("transport"), meals: value("meals")
            };
        });
    }

    function renderQuoteLines(lines = []) {
        itineraryQuoteLines.replaceChildren();
        for (const line of lines) {
            const row = document.createElement("div");
            row.className = "itinerary-quote-line";
            const label = document.createElement("label");
            label.className = "enquiry-form-field";
            label.append(document.createTextNode("Description"));
            const nameInput = document.createElement("input");
            nameInput.type = "text";
            nameInput.dataset.quoteKey = "label";
            nameInput.value = line.label || "";
            label.append(nameInput);
            const amount = document.createElement("label");
            amount.className = "enquiry-form-field";
            amount.append(document.createTextNode("Amount"));
            const amountInput = document.createElement("input");
            amountInput.type = "number";
            amountInput.min = "0";
            amountInput.step = "0.01";
            amountInput.dataset.quoteKey = "amount";
            amountInput.value = line.amount ?? "";
            amount.append(amountInput);
            const currency = document.createElement("label");
            currency.className = "enquiry-form-field";
            currency.append(document.createTextNode("Currency"));
            const currencySelect = document.createElement("select");
            currencySelect.dataset.quoteKey = "currency";
            for (const code of ["", "USD", "KES", "EUR", "GBP"]) {
                const option = document.createElement("option");
                option.value = code;
                option.textContent = code || "Select";
                currencySelect.append(option);
            }
            currencySelect.value = line.currency || "";
            currency.append(currencySelect);
            const remove = document.createElement("button");
            remove.className = "itinerary-remove-line";
            remove.type = "button";
            remove.dataset.quoteRemove = "true";
            remove.setAttribute("aria-label", "Remove pricing line");
            remove.textContent = "×";
            row.append(label, amount, currency, remove);
            itineraryQuoteLines.append(row);
        }
    }

    function readLines(value) {
        return value.split("\n").map((item) => item.trim()).filter(Boolean);
    }

    async function regenerateSection(section, dayIndex) {
        const itineraryId = itineraryForm.elements.namedItem("itineraryId").value;
        const currentVersion = Number(itineraryForm.elements.namedItem("currentVersion").value);
        if (!itineraryId) return;
        setStatus("Regenerating this section from approved package facts…");
        const result = await request("/api/admin/itinerary-regenerate", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ itineraryId, currentVersion, section, dayIndex })
        });
        currentItineraryContent = result.content;
        itineraryForm.elements.namedItem("currentVersion").value = result.currentVersion;
        itineraryDirty = false;
        if (section === "introduction") itineraryForm.elements.namedItem("introduction").value = result.content.introduction;
        if (section === "overview") itineraryForm.elements.namedItem("overview").value = result.content.overview;
        if (section === "day") renderDayCards(result.content.days || []);
        document.getElementById("itineraryEditorMeta").textContent = `Version ${result.currentVersion} · preparing · Review all facts and availability before sending.`;
        setStatus(result.message, true);
    }

    function escapeHtml(value) {
        return String(value ?? "").replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char]));
    }

    function buildProposalHtml() {
        const content = currentItineraryContent || {};
        const customer = currentItineraryCustomer || {};
        const currency = content.pricing?.currency || "Price to be confirmed";
        const money = (value, code) => value === null || value === undefined || value === "" ? "To be confirmed" : `${escapeHtml(code || currency)} ${Number(value).toLocaleString()}`;
        const images = (content.packageFacts || []).flatMap((item) => item.images || []).map((value) => {
            const filename = String(value || "").split(/[?#]/)[0].split("/").pop();
            return filename ? `${location.origin}/assets/images/${encodeURIComponent(filename)}` : "";
        }).filter(Boolean).slice(0, 4);
        const days = (content.days || []).map((day, index) => `<article class="day"><div class="day-number">DAY ${index + 1}</div><div><h2>${escapeHtml(day.title || `Day ${index + 1}`)}</h2>${day.destination ? `<p class="destination">${escapeHtml(day.destination)}</p>` : ""}<p>${escapeHtml(day.description || "Details to be confirmed.").replace(/\n/g, "<br>")}</p>${(day.activities || []).length ? `<h3>Activities</h3><ul>${day.activities.map((item) => `<li>${escapeHtml(item)}</li>`).join("")}</ul>` : ""}<div class="day-meta">${day.accommodation ? `<span><b>Stay</b>${escapeHtml(day.accommodation)}</span>` : ""}${day.transport ? `<span><b>Transport</b>${escapeHtml(day.transport)}</span>` : ""}${day.meals ? `<span><b>Meals</b>${escapeHtml(day.meals)}</span>` : ""}</div></div></article>`).join("");
        const list = (items) => `<ul>${(items || []).map((item) => `<li>${escapeHtml(item)}</li>`).join("")}</ul>`;
        const prices = (content.pricing?.quoteLines || []).map((line) => `<tr><td>${escapeHtml(line.label)}</td><td>${money(line.amount, line.currency)}</td></tr>`).join("");
        const references = (content.pricing?.packageReferences || []).map((item) => `<p>${escapeHtml(item.packageName)}: published from ${money(item.publishedPriceFrom, item.currency)} <small>(reference only; reconfirm before booking)</small></p>`).join("");
        const photos = images.length ? `<div class="photos">${images.map((src) => `<img src="${escapeHtml(src)}" alt="Safari destination photograph">`).join("")}</div>` : "";
        const travelDates = [customer.travel_start_date, customer.travel_end_date].filter(Boolean).join(" – ") || "To be confirmed";
        const travellers = [customer.adults ? `${customer.adults} adults` : "", customer.children ? `${customer.children} children` : ""].filter(Boolean).join(", ") || "To be confirmed";
        return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(content.title || "Safari Proposal")} | Eagle Pam</title><style>@page{size:A4;margin:16mm}*{box-sizing:border-box}body{margin:0;color:#26352b;font:15px/1.65 Arial,sans-serif;background:#fff}.toolbar{position:sticky;top:0;display:flex;justify-content:flex-end;gap:10px;padding:12px;background:#193d27}.toolbar button{padding:10px 16px;border:0;border-radius:8px;background:#d6a838;color:#193d27;font-weight:bold;cursor:pointer}.cover{min-height:245mm;display:flex;flex-direction:column;justify-content:space-between;padding:16mm 6mm;border-bottom:5px solid #d6a838}.brand{display:flex;align-items:center;gap:18px;color:#1e5631;font-weight:bold;letter-spacing:.08em}.brand img{width:145px;max-height:90px;object-fit:contain}.eyebrow{color:#9b7521;font-size:11px;letter-spacing:.18em;font-weight:bold}.cover h1{max-width:640px;margin:18px 0;color:#193d27;font:500 42px/1.15 Georgia,serif}.cover p{font-size:18px;color:#59665d}.customer{display:grid;grid-template-columns:1fr 1fr;gap:10px;padding:18px;border:1px solid #e4dfd2;border-radius:12px}.customer b{display:block;color:#667168;font-size:11px;text-transform:uppercase;letter-spacing:.08em}.photos{display:grid;grid-template-columns:repeat(2,1fr);gap:10px;margin:28px 0}.photos img{width:100%;height:170px;object-fit:cover;border-radius:10px}.section{padding:12mm 2mm;break-before:page}.section h2{color:#1e5631;font:500 27px Georgia,serif}.day{display:grid;grid-template-columns:74px 1fr;gap:20px;padding:20px 0;border-bottom:1px solid #e6e0d4;break-inside:avoid}.day-number{color:#9b7521;font-weight:bold;font-size:11px;letter-spacing:.1em}.day h2{margin:0;font-size:21px}.day h3{font-size:13px}.destination{color:#9b7521;font-weight:bold}.day-meta{display:flex;flex-wrap:wrap;gap:14px;margin-top:12px}.day-meta span{min-width:150px;font-size:12px}.day-meta b{display:block;color:#667168}.columns{display:grid;grid-template-columns:1fr 1fr;gap:22px}.box{padding:20px;background:#f6f5ef;border-radius:12px;break-inside:avoid}.price{width:100%;border-collapse:collapse}.price td{padding:10px;border-bottom:1px solid #ddd}.price td:last-child{text-align:right}.total{font-weight:bold;font-size:20px;color:#1e5631}.note{color:#7a5d22;background:#faf4e5;padding:14px;border-radius:9px}.footer{margin-top:32px;padding-top:18px;border-top:1px solid #ddd;color:#536157;font-size:12px}.no-print{display:block}@media print{.toolbar{display:none!important}.cover{page-break-after:always}.section{break-before:page}.no-print{display:none!important}a{color:inherit;text-decoration:none}}</style></head><body><div class="toolbar no-print"><button onclick="window.print()">Print / Save as PDF</button><button onclick="window.close()">Close preview</button></div><main><section class="cover"><div><div class="brand"><img src="${location.origin}/assets/images/eagle_pam_expeditions_logo_bold.png" alt="Eagle Pam Expeditions &amp; Travel"><span>EAGLE PAM EXPEDITIONS &amp; TRAVEL</span></div><p class="eyebrow">YOUR PRIVATE SAFARI PROPOSAL</p><h1>${escapeHtml(content.title || "Personalised Safari Itinerary")}</h1><p>${escapeHtml(content.overview || "A safari plan prepared around your travel enquiry.")}</p>${photos}</div><div class="customer"><div><b>Prepared for</b>${escapeHtml(customer.name || "Valued traveller")}</div><div><b>Travel dates</b>${escapeHtml(travelDates)}</div><div><b>Travellers</b>${escapeHtml(travellers)}</div><div><b>Destination</b>${escapeHtml(customer.destination || "As outlined in the itinerary")}</div></div></section><section class="section"><p class="eyebrow">A NOTE FOR YOU</p><h2>Welcome to your safari</h2><p>${escapeHtml(content.introduction || "We look forward to helping plan your safari.").replace(/\n/g, "<br>")}</p>${days}</section><section class="section"><p class="eyebrow">YOUR PROPOSAL DETAILS</p><h2>Pricing &amp; what's included</h2><div class="box"><h3>Pricing</h3>${references}<table class="price">${prices}<tr class="total"><td>Proposed total</td><td>${money(content.pricing?.totalPrice, currency)}</td></tr></table><p class="note">Prices, accommodation, park fees and availability must be reconfirmed by Eagle Pam staff. This proposal is not a booking confirmation.</p></div><div class="columns"><div><h3>Inclusions</h3>${list(content.inclusions)}</div><div><h3>Exclusions</h3>${list(content.exclusions)}</div></div>${(content.travel_information || []).length ? `<h3>Important travel information</h3>${list(content.travel_information)}` : ""}<footer class="footer"><b>EAGLE PAM EXPEDITIONS &amp; TRAVEL</b><br>WhatsApp: +254 111 932279 · info@eaglepamexpeditionsandtravel.com<br>www.eaglepamexpeditionsandtravel.com</footer></section></main></body></html>`;
    }

    function previewProposal() {
        if (itineraryDirty) return setStatus("Save your latest itinerary edits before previewing the PDF.");
        const preview = window.open("", "_blank");
        if (!preview) return setStatus("Allow pop-ups for this staff portal to preview the PDF.");
        preview.opener = null;
        preview.document.open();
        preview.document.write(buildProposalHtml());
        preview.document.close();
    }

    function renderPackageReferences(pricing = {}) {
        packageReferences.replaceChildren();
        for (const item of pricing.packageReferences || []) {
            const reference = document.createElement("div");
            reference.className = "itinerary-package-reference";
            const title = document.createElement("strong");
            title.textContent = item.packageName || "Package reference";
            const detail = document.createElement("span");
            detail.textContent = item.publishedPriceFrom === null ? "No published starting rate; staff quote required." : `Published from ${item.currency || "currency unconfirmed"} ${Number(item.publishedPriceFrom).toLocaleString()}; confirm current price and availability.`;
            reference.append(title, detail);
            packageReferences.append(reference);
        }
    }

    async function openItinerary(query) {
        setStatus("Loading the latest itinerary draft…");
        const result = await request(`/api/admin/itineraries?${query}`);
        const itinerary = result.itinerary;
        const content = itinerary.content || {};
        currentItineraryContent = content;
        currentItineraryCustomer = itinerary.customer || {};
        itineraryDirty = false;
        itineraryForm.elements.namedItem("itineraryId").value = itinerary.id;
        itineraryForm.elements.namedItem("currentVersion").value = itinerary.current_version;
        itineraryForm.elements.namedItem("title").value = content.title || "";
        itineraryForm.elements.namedItem("introduction").value = content.introduction || "";
        itineraryForm.elements.namedItem("overview").value = content.overview || "";
        itineraryForm.elements.namedItem("inclusions").value = (content.inclusions || []).join("\n");
        itineraryForm.elements.namedItem("exclusions").value = (content.exclusions || []).join("\n");
        itineraryForm.elements.namedItem("travelInformation").value = (content.travel_information || []).join("\n");
        itineraryForm.elements.namedItem("staffReviewNotes").value = (content.staffReviewNotes || []).join("\n");
        itineraryForm.elements.namedItem("totalPrice").value = content.pricing?.totalPrice ?? "";
        itineraryForm.elements.namedItem("currency").value = content.pricing?.currency || "";
        document.getElementById("itineraryEditorMeta").textContent = `Version ${itinerary.current_version} · ${itinerary.status} · Review all facts and availability before sending.`;
        renderDayCards(content.days || []);
        renderQuoteLines(content.pricing?.quoteLines || []);
        renderPackageReferences(content.pricing || {});
        const pdfStatus = document.getElementById("itineraryShareStatus");
        const shareActions = document.querySelector(".itinerary-share-actions");
        const downloadLink = document.getElementById("itineraryDownloadLink");
        currentProposalId = "";
        shareActions.hidden = true;
        downloadLink.hidden = true;
        pdfStatus.textContent = "Checking for a saved proposal PDF…";
        request(`/api/admin/proposal-files?itineraryId=${encodeURIComponent(itinerary.id)}&version=${encodeURIComponent(itinerary.current_version)}`)
            .then((file) => {
                currentProposalId = file.proposalId;
                shareActions.hidden = false;
                downloadLink.href = file.downloadUrl;
                downloadLink.hidden = false;
                pdfStatus.textContent = "Private PDF is ready to share; its link expires in seven days.";
            })
            .catch(() => { pdfStatus.textContent = "Save a PDF from Preview, then upload it here to enable sharing."; });
        itineraryDialog.showModal();
        setStatus("Itinerary draft opened for staff editing.", true);
    }

    document.querySelectorAll("[data-portal-tab]").forEach((tab) => {
        tab.addEventListener("click", () => {
            const selected = tab.dataset.portalTab;
            document.querySelectorAll("[data-portal-tab]").forEach((item) => {
                const isActive = item === tab;
                item.classList.toggle("is-active", isActive);
                item.setAttribute("aria-selected", String(isActive));
            });
            document.querySelectorAll("[data-portal-panel]").forEach((content) => {
                content.hidden = content.dataset.portalPanel !== selected;
            });
            if (selected === "enquiries") void loadData();
        });
    });

    document.getElementById("enquiryAddNew").addEventListener("click", () => fillForm());
    document.getElementById("packageCatalogOpen").addEventListener("click", () => {
        packageDialog.showModal();
        void loadPackages().catch((error) => packageStatus(error.message));
    });
    document.getElementById("packageCatalogClose").addEventListener("click", () => packageDialog.close());
    packageList.addEventListener("click", (event) => {
        const item = event.target.closest("[data-package-id]");
        if (item) selectPackage(safariPackages.find((row) => row.id === item.dataset.packageId));
    });
    packageForm.addEventListener("submit", async (event) => {
        event.preventDefault();
        if (!packageForm.reportValidity()) return;
        const button = document.getElementById("packageCatalogSave");
        button.disabled = true;
        packageStatus("Saving reviewed safari package facts…");
        const values = Object.fromEntries(new FormData(packageForm).entries());
        values.active = packageForm.elements.namedItem("active").checked;
        values.needsStaffReview = packageForm.elements.namedItem("needsStaffReview").checked;
        values.accommodationOptions = values.accommodationOptions || "";
        values.activities = values.activities || "";
        values.inclusions = values.inclusions || "";
        values.exclusions = values.exclusions || "";
        values.images = values.images || "";
        try {
            const result = await request("/api/admin/packages", {
                method: "PATCH",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(values)
            });
            safariPackages = safariPackages.map((item) => item.id === result.package.id ? result.package : item);
            selectPackage(result.package);
            packageStatus(result.message);
        } catch (error) {
            packageStatus(error.message);
        } finally {
            button.disabled = false;
        }
    });
    emailImportButton.addEventListener("click", async () => {
        emailImportButton.disabled = true;
        setStatus("Checking the mailbox for recent enquiries…");
        try {
            const result = await request("/api/admin/email-import", { method: "POST" });
            const outcome = result.outcome || {};
            setStatus(`${result.message || "Mailbox import complete."} ${outcome.failed ? `${outcome.failed} message(s) could not be read.` : ""}`, true);
            await loadData(true);
        } catch (error) {
            setStatus(error.message);
        } finally {
            emailImportButton.disabled = false;
        }
    });
    document.getElementById("enquiryRefresh").addEventListener("click", () => void loadData(true));
    document.getElementById("enquiryEditorCancel").addEventListener("click", () => dialog.close());
    document.getElementById("enquiryEditorClose").addEventListener("click", () => dialog.close());
    search.addEventListener("input", render);
    statusFilter.addEventListener("change", render);

    generateButton.addEventListener("click", async () => {
        const enquiryId = form.elements.namedItem("id").value;
        if (!enquiryId) return;
        generateButton.disabled = true;
        setStatus("Preparing a draft from the approved safari package catalogue…");
        try {
            const result = await request("/api/admin/itinerary-generate", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ enquiryId })
            });
            dialog.close();
            await openItinerary(`itineraryId=${encodeURIComponent(result.itinerary.id)}`);
            setStatus(result.message, true);
        } catch (error) {
            setStatus(error.message);
        } finally {
            generateButton.disabled = false;
        }
    });
    document.getElementById("itineraryEditorClose").addEventListener("click", () => itineraryDialog.close());
    document.getElementById("itineraryPreviewPdf").addEventListener("click", previewProposal);
    document.getElementById("itineraryEditorCancel").addEventListener("click", () => itineraryDialog.close());
    document.getElementById("itineraryAddDay").addEventListener("click", () => {
        itineraryDirty = true;
        renderDayCards([...readDayCards(), { title: "", destination: "", description: "", activities: [], accommodation: "", transport: "", meals: "" }]);
    });
    document.getElementById("itineraryAddQuoteLine").addEventListener("click", () => {
        itineraryDirty = true;
        renderQuoteLines([
        ...[...itineraryQuoteLines.children].map((row) => ({
            label: row.querySelector('[data-quote-key="label"]').value,
            amount: row.querySelector('[data-quote-key="amount"]').value,
            currency: row.querySelector('[data-quote-key="currency"]').value
        })), { label: "", amount: "", currency: "" }
        ]);
    });
    itineraryDays.addEventListener("click", (event) => {
        const button = event.target.closest("[data-day-action]");
        if (!button) return;
        const card = button.closest(".itinerary-day-card");
        const action = button.dataset.dayAction;
        if (action !== "regenerate") itineraryDirty = true;
        if (action === "regenerate") {
            const dayIndex = [...itineraryDays.children].indexOf(card);
            button.disabled = true;
            void regenerateSection("day", dayIndex).catch((error) => setStatus(error.message)).finally(() => { button.disabled = false; });
            return;
        }
        if (action === "remove") card.remove();
        if (action === "up" && card.previousElementSibling) itineraryDays.insertBefore(card, card.previousElementSibling);
        if (action === "down" && card.nextElementSibling) itineraryDays.insertBefore(card.nextElementSibling, card);
        if (!itineraryDays.children.length) renderDayCards([]);
        refreshDayHeadings();
    });
    itineraryDialog.addEventListener("click", (event) => {
        const button = event.target.closest("[data-regenerate-section]");
        if (!button) return;
        button.disabled = true;
        void regenerateSection(button.dataset.regenerateSection).catch((error) => setStatus(error.message)).finally(() => { button.disabled = false; });
    });
    itineraryQuoteLines.addEventListener("click", (event) => {
        if (event.target.closest("[data-quote-remove]")) {
            event.target.closest(".itinerary-quote-line").remove();
            itineraryDirty = true;
        }
    });
    itineraryDialog.addEventListener("input", () => { itineraryDirty = true; });
    itineraryDialog.addEventListener("change", () => { itineraryDirty = true; });

    itineraryForm.addEventListener("submit", async (event) => {
        event.preventDefault();
        if (!itineraryForm.reportValidity()) return;
        const saveButton = document.getElementById("itineraryEditorSave");
        const content = {
            ...currentItineraryContent,
            title: itineraryForm.elements.namedItem("title").value.trim(),
            introduction: itineraryForm.elements.namedItem("introduction").value.trim(),
            overview: itineraryForm.elements.namedItem("overview").value.trim(),
            days: readDayCards(),
            inclusions: readLines(itineraryForm.elements.namedItem("inclusions").value),
            exclusions: readLines(itineraryForm.elements.namedItem("exclusions").value),
            travel_information: readLines(itineraryForm.elements.namedItem("travelInformation").value),
            staffReviewNotes: readLines(itineraryForm.elements.namedItem("staffReviewNotes").value),
            pricing: {
                ...(currentItineraryContent?.pricing || {}),
                quoteLines: [...itineraryQuoteLines.children].map((row) => ({
                    label: row.querySelector('[data-quote-key="label"]').value.trim(),
                    amount: row.querySelector('[data-quote-key="amount"]').value,
                    currency: row.querySelector('[data-quote-key="currency"]').value
                })),
                totalPrice: itineraryForm.elements.namedItem("totalPrice").value,
                currency: itineraryForm.elements.namedItem("currency").value
            }
        };
        saveButton.disabled = true;
        try {
            const saved = await request("/api/admin/itineraries", {
                method: "PATCH",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    itineraryId: itineraryForm.elements.namedItem("itineraryId").value,
                    currentVersion: Number(itineraryForm.elements.namedItem("currentVersion").value),
                    content
                })
            });
            currentItineraryContent = saved.itinerary.content;
            itineraryDirty = false;
            itineraryForm.elements.namedItem("currentVersion").value = saved.itinerary.current_version;
            document.getElementById("itineraryEditorMeta").textContent = `Version ${saved.itinerary.current_version} · ${saved.itinerary.status} · Review all facts and availability before sending.`;
            setStatus(saved.message || "Itinerary version saved.", true);
            await loadData(true);
        } catch (error) {
            setStatus(error.message);
        } finally {
            saveButton.disabled = false;
        }
    });

    document.getElementById("itineraryPdfUpload").addEventListener("click", async () => {
        const file = document.getElementById("itineraryPdfFile").files[0];
        const status = document.getElementById("itineraryShareStatus");
        if (itineraryDirty) return setStatus("Save the latest itinerary version before uploading its PDF.");
        if (!file || file.type !== "application/pdf" || file.size > 10 * 1024 * 1024) {
            status.textContent = "Choose a PDF file smaller than 10 MB.";
            return;
        }
        const button = document.getElementById("itineraryPdfUpload");
        button.disabled = true;
        status.textContent = "Uploading PDF to private proposal storage…";
        try {
            const metadata = {
                itineraryId: itineraryForm.elements.namedItem("itineraryId").value,
                version: Number(itineraryForm.elements.namedItem("currentVersion").value),
                totalPrice: currentItineraryContent?.pricing?.totalPrice ?? null,
                currency: currentItineraryContent?.pricing?.currency || null
            };
            const upload = await request("/api/admin/proposal-files", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(metadata)
            });
            const uploaded = await fetch(upload.uploadUrl, { method: "PUT", headers: { "Content-Type": "application/pdf" }, body: file });
            if (!uploaded.ok) throw new Error("Supabase could not store the PDF. Create a new upload link and try again.");
            const response = await request("/api/admin/proposal-files", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ ...metadata, action: "finalize", storagePath: upload.storagePath })
            });
            currentProposalId = response.proposalId;
            const actions = document.querySelector(".itinerary-share-actions");
            actions.hidden = false;
            const link = document.getElementById("itineraryDownloadLink");
            link.href = response.downloadUrl;
            link.hidden = false;
            status.textContent = response.message;
        } catch (error) {
            status.textContent = error.message;
        } finally {
            button.disabled = false;
        }
    });

    document.getElementById("itineraryEmailProposal").addEventListener("click", async () => {
        if (!currentProposalId) return;
        if (!window.confirm("Have you reviewed and approved this proposal, including dates, availability and pricing? Confirm to send it by email.")) return;
        const result = await request("/api/admin/proposal-share", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ proposalId: currentProposalId, action: "email", approved: true })
        }).catch((error) => ({ error: error.message }));
        document.getElementById("itineraryShareStatus").textContent = result.error || result.message;
    });

    document.getElementById("itineraryWhatsAppProposal").addEventListener("click", async () => {
        if (!currentProposalId) return;
        const status = document.getElementById("itineraryShareStatus");
        try {
            const share = await request(`/api/admin/proposal-share?proposalId=${encodeURIComponent(currentProposalId)}`);
            const opened = window.open(share.whatsappUrl, "_blank", "noopener,noreferrer");
            if (!opened) return setStatus("Allow pop-ups to prepare the WhatsApp message.");
            if (!window.confirm("Did you send the proposal in WhatsApp? Confirm to record the sent date.")) return;
            const result = await request("/api/admin/proposal-share", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ proposalId: currentProposalId, action: "record_whatsapp_sent" })
            });
            status.textContent = result.message;
        } catch (error) {
            status.textContent = error.message;
        }
    });

    for (const [id, responseStatus] of [["itineraryMarkAccepted", "accepted"], ["itineraryMarkDeclined", "declined"]]) {
        document.getElementById(id).addEventListener("click", async () => {
            if (!currentProposalId || !window.confirm(`Record the customer's proposal response as ${responseStatus}?`)) return;
            try {
                const result = await request("/api/admin/proposal-share", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ proposalId: currentProposalId, action: "record_response", response: responseStatus })
                });
                document.getElementById("itineraryShareStatus").textContent = result.message;
                await loadData(true);
            } catch (error) {
                document.getElementById("itineraryShareStatus").textContent = error.message;
            }
        });
    }

    enquiryList.addEventListener("click", (event) => {
        const itineraryButton = event.target.closest("[data-enquiry-itinerary]");
        if (itineraryButton) {
            void openItinerary(`enquiryId=${encodeURIComponent(itineraryButton.dataset.enquiryItinerary)}`).catch((error) => setStatus(error.message));
            return;
        }
        const button = event.target.closest("[data-enquiry-edit]");
        if (!button) return;
        const enquiry = enquiries.find((item) => item.id === button.dataset.enquiryEdit);
        if (enquiry) fillForm(enquiry);
    });

    form.addEventListener("submit", async (event) => {
        event.preventDefault();
        if (!form.reportValidity()) return;
        const saveButton = document.getElementById("enquiryEditorSave");
        const id = form.elements.namedItem("id").value;
        const values = Object.fromEntries(new FormData(form).entries());
        values.datesFlexible = form.elements.namedItem("datesFlexible").checked;
        values.safariInterests = values.safariInterests.split(",").map((item) => item.trim()).filter(Boolean);
        values.status = form.elements.namedItem("status").value;
        saveButton.disabled = true;
        setStatus(id ? "Saving enquiry changes…" : "Saving enquiry…");
        try {
            const result = await request("/api/admin/enquiries", {
                method: id ? "PATCH" : "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ ...values, id })
            });
            dialog.close();
            setStatus(result.message || "Enquiry saved.", true);
            await loadData(true);
        } catch (error) {
            setStatus(error.message);
            if (error.duplicate?.id) {
                const existing = enquiries.find((item) => item.id === error.duplicate.id);
                if (existing) {
                    if (dialog.open) dialog.close();
                    fillForm(existing);
                }
            }
        } finally {
            saveButton.disabled = false;
        }
    });
})();

const { URLSearchParams } = require("node:url");

function getZohoConfig() {
    const mailBase = (process.env.ZOHO_MAIL_API_URL || "https://mail.zoho.com").replace(/\/+$/, "");
    const accountsBase = (process.env.ZOHO_ACCOUNTS_URL || "https://accounts.zoho.com").replace(/\/+$/, "");
    const accountId = process.env.ZOHO_ACCOUNT_ID || "";
    const folderId = process.env.ZOHO_INBOX_FOLDER_ID || "";
    const clientId = process.env.ZOHO_CLIENT_ID || "";
    const clientSecret = process.env.ZOHO_CLIENT_SECRET || "";
    const refreshToken = process.env.ZOHO_REFRESH_TOKEN || "";
    return {
        mailBase,
        accountsBase,
        accountId,
        folderId,
        clientId,
        clientSecret,
        refreshToken,
        configured: Boolean(accountId && folderId && clientId && clientSecret && refreshToken)
    };
}

async function parseJsonResponse(response, service) {
    const raw = await response.text();
    let data;
    try {
        data = raw ? JSON.parse(raw) : {};
    } catch {
        throw new Error(`${service} returned an unreadable response.`);
    }
    if (!response.ok || (data.status?.code && Number(data.status.code) >= 400)) {
        console.error(`${service} request failed.`, { status: response.status, apiCode: data.status?.code });
        throw new Error(`${service} could not complete the mailbox request.`);
    }
    return data;
}

async function getZohoAccessToken(config) {
    const params = new URLSearchParams({
        refresh_token: config.refreshToken,
        client_id: config.clientId,
        client_secret: config.clientSecret,
        grant_type: "refresh_token"
    });
    const response = await fetch(`${config.accountsBase}/oauth/v2/token`, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: params
    });
    const data = await parseJsonResponse(response, "Zoho OAuth");
    if (!data.access_token) throw new Error("Zoho did not provide an access token. Check the mailbox OAuth configuration.");
    return data.access_token;
}

async function zohoGet(config, accessToken, endpoint, query = {}) {
    const url = new URL(`${config.mailBase}/api/${endpoint.replace(/^\/+/, "")}`);
    for (const [key, value] of Object.entries(query)) url.searchParams.set(key, String(value));
    const response = await fetch(url, {
        headers: {
            Accept: "application/json",
            "Content-Type": "application/json",
            Authorization: `Zoho-oauthtoken ${accessToken}`
        }
    });
    return parseJsonResponse(response, "Zoho Mail");
}

function decodeHtml(value) {
    return String(value || "")
        .replace(/<\s*br\s*\/?\s*>/gi, "\n")
        .replace(/<\/(?:p|div|li|tr|h[1-6])\s*>/gi, "\n")
        .replace(/<[^>]*>/g, " ")
        .replace(/&nbsp;|&#160;/gi, " ")
        .replace(/&lt;/gi, "<")
        .replace(/&gt;/gi, ">")
        .replace(/&quot;/gi, '"')
        .replace(/&#39;|&apos;/gi, "'")
        .replace(/&amp;/gi, "&")
        .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)))
        .replace(/[ \t]+/g, " ")
        .replace(/\n\s*\n\s*\n/g, "\n\n")
        .trim()
        .slice(0, 12000);
}

function getSender(message) {
    const address = String(message.fromAddress || "").match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i)?.[0] || "";
    const label = String(message.sender || "").replace(/<[^>]*>/g, "").trim();
    return { email: address.toLowerCase(), name: label && !label.includes("@") ? label : "" };
}

function firstMatch(text, patterns) {
    for (const pattern of patterns) {
        const value = text.match(pattern)?.[1]?.trim();
        if (value) return value.slice(0, 180);
    }
    return "";
}

function extractEnquiry(message, content) {
    const originalMessage = decodeHtml(content);
    const subject = String(message.subject || "").trim();
    const body = `${subject}\n${originalMessage}`;
    const sender = getSender(message);
    const labelled = (label) => new RegExp(`(?:^|\\n)\\s*${label}\\s*[:\\-]\\s*([^\\n]+)`, "i");
    const name = firstMatch(body, [labelled("name"), labelled("full name")]) || sender.name;
    const destination = firstMatch(body, [labelled("destination"), labelled("where would you like to go"), labelled("safari destination")]);
    const country = firstMatch(body, [labelled("country"), labelled("country of residence")]);
    const phone = firstMatch(body, [labelled("phone"), labelled("telephone"), labelled("whatsapp"), labelled("mobile")]);
    const adultsValue = firstMatch(body, [labelled("adults"), labelled("number of adults")]);
    const childrenValue = firstMatch(body, [labelled("children"), labelled("number of children")]);
    const adultCount = adultsValue.match(/\d{1,2}/)?.[0];
    const childCount = childrenValue.match(/\d{1,2}/)?.[0];
    const startDate = firstMatch(body, [labelled("travel start date"), labelled("arrival date"), labelled("start date"), labelled("travel dates")]);
    const endDate = firstMatch(body, [labelled("travel end date"), labelled("departure date"), labelled("end date")]);
    const isoDate = (value) => /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : "";
    const parsedStart = isoDate(startDate);
    const parsedEnd = isoDate(endDate);
    const budgetText = firstMatch(body, [labelled("budget"), labelled("approximate budget")]);
    const budgetAmount = budgetText.match(/(?:USD|KES|EUR|GBP)?\s*([\d,]+(?:\.\d{1,2})?)/i)?.[1]?.replace(/,/g, "") || "";
    const budgetCurrency = budgetText.match(/\b(USD|KES|EUR|GBP)\b/i)?.[1]?.toUpperCase() || "";
    const accommodationPreference = firstMatch(body, [labelled("accommodation"), labelled("accommodation preference")]);
    const interests = firstMatch(body, [labelled("interests"), labelled("safari interests"), labelled("activities")]);
    const specialRequests = firstMatch(body, [labelled("special requests"), labelled("message"), labelled("additional information")]);

    return {
        name,
        email: sender.email,
        phone,
        country,
        destination,
        travelStartDate: parsedStart,
        travelEndDate: parsedEnd,
        adults: adultCount || "",
        children: childCount || "",
        budgetAmount,
        budgetCurrency,
        accommodationPreference,
        safariInterests: interests ? interests.split(/[,;]/).map((item) => item.trim()).filter(Boolean) : [],
        specialRequests: specialRequests || originalMessage,
        originalMessage: [subject ? `Subject: ${subject}` : "", `From: ${sender.email || message.fromAddress || "Unknown"}`, originalMessage].filter(Boolean).join("\n\n"),
        source: "email",
        sourceExternalId: String(message.messageId || ""),
        status: "new"
    };
}

module.exports = { getZohoConfig, getZohoAccessToken, zohoGet, extractEnquiry };

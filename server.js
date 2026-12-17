const express = require("express");
const QRCode = require("qrcode");
const { Client, LocalAuth } = require("whatsapp-web.js");

const app = express();
app.use(express.json());

const PORT = process.env.PORT || 3000;
const API_KEY = process.env.WA_BRIDGE_API_KEY || "my_secret_wa_key_123";
const DEFAULT_MSG =
  process.env.WA_MESSAGE_TEXT ||
  "hi kamon achen bondhuder sathe moja ba prank er jonno telegram bot used korun https://t.me/flashbomberbBot";

let isReady = false;
let latestQrDataUrl = null;

const client = new Client({
  authStrategy: new LocalAuth({ clientId: "tg-wa-sender" }),
  puppeteer: {
    headless: true,
    args: [
      "--no-sandbox",
      "--disable-setuid-sandbox",
      "--disable-dev-shm-usage",
      "--disable-gpu",
      "--no-zygote",
      "--single-process"
    ]
  }
});

client.on("qr", async (qr) => {
  isReady = false;
  try {
    latestQrDataUrl = await QRCode.toDataURL(qr);
    console.log("[WA QR] নতুন QR কোড তৈরি হয়েছে! /qr লিংকে গিয়ে স্ক্যান করুন।");
  } catch (err) {
    console.error("[QR ERROR]", err);
  }
});

client.on("ready", () => {
  isReady = true;
  latestQrDataUrl = null;
  console.log("[WA READY] WhatsApp কানেক্ট হয়ে গেছে!");
});

client.on("auth_failure", (msg) => {
  isReady = false;
  console.error("[WA AUTH FAILURE]", msg);
});

client.on("disconnected", (reason) => {
  isReady = false;
  console.log("[WA DISCONNECTED]", reason);
});

app.get("/", (req, res) => {
  res.json({
    status: "running",
    whatsapp_connected: isReady,
    scan_qr_at: isReady ? null : "/qr"
  });
});

app.get("/qr", (req, res) => {
  if (isReady) {
    return res.send("<h2>WhatsApp ইতিমধ্যে কানেক্টেড আছে!</h2>");
  }
  if (!latestQrDataUrl) {
    return res.send("<h2>QR কোড তৈরি হচ্ছে... ৫ সেকেন্ড পর রিফ্রেশ দিন।</h2>");
  }
  res.send(`
    <html>
      <body style="display:flex;flex-direction:column;align-items:center;justify-content:center;height:100vh;font-family:sans-serif;">
        <h2>আপনার WhatsApp দিয়ে নিচের QR কোডটি স্ক্যান করুন</h2>
        <img src="${latestQrDataUrl}" style="width:300px;height:300px;" />
        <p>স্ক্যান হয়ে গেলে এই পেজ বন্ধ করতে পারেন।</p>
      </body>
    </html>
  `);
});

app.post("/send", async (req, res) => {
  if (API_KEY) {
    const authHeader = req.headers.authorization || "";
    if (authHeader !== `Bearer ${API_KEY}`) {
      return res.status(401).json({ error: "Unauthorized" });
    }
  }

  if (!isReady) {
    return res.status(503).json({
      has_whatsapp: false,
      contact_saved: false,
      sent: false,
      error: "WhatsApp কানেক্ট করা নেই। /qr লিংকে গিয়ে স্ক্যান করুন।"
    });
  }

  const rawPhone = String(req.body.phone || "").replace(/\D/g, "");
  const message = String(req.body.message || DEFAULT_MSG);
  const shouldSaveContact = req.body.save_contact !== false;

  if (!rawPhone) {
    return res.status(400).json({ error: "Invalid phone number" });
  }

  try {
    const numberId = await client.getNumberId(rawPhone);
    if (!numberId) {
      console.log(`[NO WA] ${rawPhone} নম্বরে WhatsApp নেই।`);
      return res.json({
        has_whatsapp: false,
        contact_saved: false,
        sent: false
      });
    }

    let contactSaved = false;
    if (shouldSaveContact) {
      try {
        const contact = await client.getContactById(numberId._serialized);
        if (contact && typeof contact.save === "function") {
          await contact.save(`TG_${rawPhone}`);
          contactSaved = true;
          console.log(`[SAVED] ${rawPhone} কন্টাক্টে সেভ হয়েছে।`);
        }
      } catch (saveErr) {
        console.log(`[SAVE WARN] ${rawPhone}: ${saveErr.message}`);
      }
    }

    await client.sendMessage(numberId._serialized, message);
    console.log(`[SENT] ${rawPhone} -> "${message}"`);

    return res.json({
      has_whatsapp: true,
      contact_saved: contactSaved,
      sent: true
    });
  } catch (err) {
    console.error(`[SEND ERR] ${rawPhone}:`, err);
    return res.status(500).json({
      has_whatsapp: true,
      contact_saved: false,
      sent: false,
      error: err.message
    });
  }
});

client.initialize();

app.listen(PORT, () => {
  console.log(`[WA BRIDGE RUNNING] Port ${PORT}`);
});

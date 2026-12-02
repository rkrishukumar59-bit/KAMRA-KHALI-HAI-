const { execSync } = require("child_process");
try { require.resolve("telegraf"); } catch (e) { execSync("npm install telegraf express"); }

const { Telegraf, Markup } = require("telegraf");
const express = require("express");

const BOT_TOKEN = process.env.BOT_TOKEN;
const WIX_API_KEY = process.env.WIX_API_KEY;
const WIX_SITE_ID = "0fc9717f-36c0-4f87-9a53-14f7eb76cf29";
const UPI_ID = process.env.UPI_ID;
const UNLOCK_FEE = 10;

const bot = new Telegraf(BOT_TOKEN);
const userState = {};

async function wixReq(endpoint, body) {
  const res = await fetch(`https://www.wixapis.com/wix-data/v2/${endpoint}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Authorization": WIX_API_KEY,
      "wix-site-id": WIX_SITE_ID
    },
    body: JSON.stringify(body)
  });
  return res.json();
}

bot.start((ctx) => {
  userState[ctx.chat.id] = {};
  ctx.reply("🙏 *Welcome to Allahabad!*\n\nRoom, Flat ya Lodge dhundhne ke liye neeche *Location* par click karein:", {
    parse_mode: "Markdown",
    ...Markup.inlineKeyboard([[Markup.button.callback("📍 Location", "SELECT_LOCATION")]])
  });
});

bot.action("SELECT_LOCATION", (ctx) => {
  ctx.answerCbQuery();
  const locs = [["Katra", "Allahpur"], ["Salori", "Chhota Baghara"], ["Rajapur", "Daraganj"], ["Naini", "Jhusi"], ["Kydganj", "Rampur"]];
  ctx.editMessageText("📍 *Location chunein:*", {
    parse_mode: "Markdown",
    ...Markup.inlineKeyboard(locs.map(r => r.map(l => Markup.button.callback(`📍 ${l}`, `LOC_${l}`))))
  });
});

bot.action(/^LOC_(.+)$/, (ctx) => {
  ctx.answerCbQuery();
  userState[ctx.chat.id] = { location: ctx.match[1] };
  ctx.editMessageText(`📍 *${ctx.match[1]}*\n\n👤 *Gender chunein:*`, {
    parse_mode: "Markdown",
    ...Markup.inlineKeyboard([[
      Markup.button.callback("👦 Male", "GENDER_Male"),
      Markup.button.callback("👧 Female", "GENDER_Female")
    ]])
  });
});

bot.action(/^GENDER_(.+)$/, (ctx) => {
  ctx.answerCbQuery();
  userState[ctx.chat.id].gender = ctx.match[1];
  ctx.editMessageText(`👤 *${ctx.match[1]}*\n\n🏠 *Kaisa room chahiye?*`, {
    parse_mode: "Markdown",
    ...Markup.inlineKeyboard([
      [Markup.button.callback("🏢 Flat", "TYPE_Flat")],
      [Markup.button.callback("🛏️ Room", "TYPE_Room")],
      [Markup.button.callback("🏨 Lodge", "TYPE_Lodge")]
    ])
  });
});

bot.action("TYPE_Flat", (ctx) => {
  ctx.answerCbQuery();
  userState[ctx.chat.id].type = "Flat";
  ctx.editMessageText("🏢 *Kaunsa Flat chahiye?*", {
    parse_mode: "Markdown",
    ...Markup.inlineKeyboard([[
      Markup.button.callback("1 BHK", "SUB_1 BHK"),
      Markup.button.callback("2 BHK", "SUB_2 BHK"),
      Markup.button.callback("3 BHK", "SUB_3 BHK")
    ]])
  });
});

bot.action("TYPE_Room", (ctx) => {
  ctx.answerCbQuery();
  userState[ctx.chat.id].type = "Room";
  ctx.editMessageText("🛏️ *Room mein kya chahiye?*", {
    parse_mode: "Markdown",
    ...Markup.inlineKeyboard([
      [Markup.button.callback("🚿 Separate Washroom", "SUB_Separate Washroom")],
      [Markup.button.callback("🍳 Separate Kitchen", "SUB_Separate Kitchen")],
      [Markup.button.callback("✅ Dono chahiye", "SUB_Dono")]
    ])
  });
});

bot.action("TYPE_Lodge", async (ctx) => {
  ctx.answerCbQuery();
  userState[ctx.chat.id].type = "Lodge";
  userState[ctx.chat.id].subType = "Lodge";
  await showRooms(ctx);
});

bot.action(/^SUB_(.+)$/, async (ctx) => {
  ctx.answerCbQuery();
  userState[ctx.chat.id].subType = ctx.match[1];
  await showRooms(ctx);
});

async function showRooms(ctx) {
  const s = userState[ctx.chat.id] || {};
  await ctx.editMessageText("🔍 *Rooms dhundhe ja rahe hain...*", { parse_mode: "Markdown" });

  const res = await wixReq("items/query", {
    dataCollectionId: "AllahabadRooms",
    query: { filter: { available: { $eq: true } }, paging: { limit: 30 } }
  });

  const matched = (res.dataItems || []).filter(item => {
    const d = item.data || {};
    const areaOk = (d.area || "").toLowerCase().includes((s.location || "").toLowerCase());
    const tStr = (d.tenantType || "").toLowerCase();
    const genderOk = !tStr || tStr.includes("any") || tStr.includes("both") ||
      (s.gender === "Male" && (tStr.includes("boy") || tStr.includes("male"))) ||
      (s.gender === "Female" && (tStr.includes("girl") || tStr.includes("female")));
    const rStr = `${d.roomType || ""} ${d.title || ""} ${(d.amenities || []).join(" ")}`.toLowerCase();
    const typeOk = rStr.includes((s.type || "").toLowerCase());
    let subOk = true;
    if (s.subType && s.subType !== "Lodge") {
      subOk = s.subType === "Dono"
        ? (rStr.includes("washroom") && rStr.includes("kitchen"))
        : rStr.includes(s.subType.toLowerCase());
    }
    return areaOk && genderOk && typeOk && subOk;
  });

  if (!matched.length) {
    return ctx.reply(`❌ *${s.location}* mein *${s.gender} - ${s.subType}* ka room abhi available nahi hai.\n\nDobara search ke liye /start dabayein.`, { parse_mode: "Markdown" });
  }

  for (const item of matched) {
    const r = item.data;
    await ctx.reply(
      `🏠 *${r.title}*\n📍 *Location:* ${r.area}\n💰 *Rent:* ₹${r.rent}/month | *Deposit:* ₹${r.deposit || 0}\n🏷️ *Type:* ${r.roomType} (${r.tenantType})\n✨ *Facilities:* ${(r.amenities || []).join(", ") || "Standard"}\n\n🔒 *Owner ka number lene ke liye ₹${UNLOCK_FEE} pay karein:*`,
      {
        parse_mode: "Markdown",
        ...Markup.inlineKeyboard([[Markup.button.callback(`💳 Pay ₹${UNLOCK_FEE} & Get Owner Number`, `PAY_${r.slug}`)]])
      }
    );
  }
}

bot.action(/^PAY_(.+)$/, async (ctx) => {
  ctx.answerCbQuery();
  const slug = ctx.match[1];
  userState[ctx.chat.id].paySlug = slug;
  const upiLink = `upi://pay?pa=${UPI_ID}&pn=RoomFinder&am=${UNLOCK_FEE}&cu=INR&tn=${slug}`;

  await ctx.reply(
    `💳 *Payment: ₹${UNLOCK_FEE} Only*\n\n1️⃣ Neeche UPI par *₹${UNLOCK_FEE}* pay karein:\n📲 UPI ID: \`${UPI_ID}\`\n🔗 [Pay ₹${UNLOCK_FEE} Now](${upiLink})\n\n2️⃣ Payment ke turant baad *12-digit UTR number* yahan bhejein — turant owner ka number mil jayega!`,
    { parse_mode: "Markdown", disable_web_page_preview: true }
  );
});

bot.on("text", async (ctx) => {
  const utr = ctx.message.text.trim();
  const slug = userState[ctx.chat.id]?.paySlug;
  if (!slug) return;

  if (!/^\d{12}$/.test(utr)) {
    return ctx.reply("⚠️ Sahi *12-digit UTR number* bhejein (jaise: `432198765432`).", { parse_mode: "Markdown" });
  }

  const used = await wixReq("items/query", { dataCollectionId: "PaymentLogs", query: { filter: { utr: { $eq: utr } } } });
  if ((used.dataItems || []).length > 0) {
    return ctx.reply("❌ Yeh UTR pehle use ho chuka hai.");
  }

  const owners = await wixReq("items/query", { dataCollectionId: "AllahabadRoomOwners", query: { filter: { roomSlug: { $eq: slug } } } });
  if (!(owners.dataItems || []).length) {
    return ctx.reply("⚠️ Is room ka owner number abhi update nahi hai.");
  }

  const owner = owners.dataItems[0].data;
  await wixReq("items", {
    dataCollectionId: "PaymentLogs",
    dataItem: { data: { utr, payerMobile: String(ctx.chat.id), payerUpi: "Telegram", roomSlug: slug, roomTitle: owner.roomTitle || slug, paidAt: new Date().toISOString() } }
  });

  userState[ctx.chat.id].paySlug = null;
  await ctx.reply(
    `✅ *Payment Successful!*\n\n🏠 *Room:* ${owner.roomTitle || slug}\n👤 *Owner Name:* ${owner.ownerName}\n📞 *Owner Number:* \`${owner.ownerPhone}\`\n\nNaya room dekhne ke liye /start dabayein.`,
    { parse_mode: "Markdown" }
  );
});

const app = express();
app.get("/", (_, res) => res.send("Bot Active"));
app.listen(process.env.PORT || 3000);
bot.launch();
console.log("Bot Started!");

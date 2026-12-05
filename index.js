const { Telegraf, Markup } = require("telegraf");
const express = require("express");

const BOT_TOKEN = process.env.BOT_TOKEN;
const ADMIN_ID = Number(process.env.ADMIN_ID);
const API_URL = "https://vyybmmlmjmsqmwgqtgju.supabase.co/functions/v1/room-finder-api";
const API_SECRET = process.env.ROOMFINDER_API_SECRET;
const UPI_ID = process.env.UPI_ID;
const PRICE = 29;

if (!BOT_TOKEN || !ADMIN_ID || !API_SECRET || !UPI_ID) {
  throw new Error("BOT_TOKEN, ADMIN_ID, ROOMFINDER_API_SECRET aur UPI_ID set karein");
}

const bot = new Telegraf(BOT_TOKEN);
const app = express();
const states = {};

async function api(action, data = {}) {
  const res = await fetch(API_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-app-secret": API_SECRET
    },
    body: JSON.stringify({ action, ...data })
  });
  const result = await res.json();
  if (!res.ok || result.error) throw new Error(result.error || "API error");
  return result.data;
}

const areas = [
  "Katra", "Civil Lines", "Rajapur", "Rasulabad",
  "Muzaffarpur", "Teliarganj", "Chhota Baghada",
  "Shivpur", "Chandpur", "Salori", "Allahpur",
  "Shantipuram", "Fafamau", "Daraganj",
  "George Town", "Naini", "Jhusi", "Other"
];

function buttons(items, prefix, columns = 2) {
  const rows = [];
  for (let i = 0; i < items.length; i += columns) {
    rows.push(items.slice(i, i + columns).map(x =>
      Markup.button.callback(x, `${prefix}${x}`)
    ));
  }
  return Markup.inlineKeyboard(rows);
}

bot.start(async ctx => {
  states[ctx.from.id] = {};
  await ctx.reply(
    "🙏 *Welcome to Room Finder Allahabad!*\n\nApne liye Room, Flat ya Hostel khojiye.\n\n📍 Sabse pehle area chunein:",
    { parse_mode: "Markdown", ...buttons(areas, "AREA_") }
  );
});

bot.action(/^AREA_(.+)$/, async ctx => {
  await ctx.answerCbQuery();
  states[ctx.from.id] = { area: ctx.match[1] };
  await ctx.editMessageText("👤 Kiske liye chahiye?", {
    ...buttons(["Boy", "Girl", "Family", "Other", "Any"], "GENDER_")
  });
});

bot.action(/^GENDER_(.+)$/, async ctx => {
  await ctx.answerCbQuery();
  states[ctx.from.id].gender = ctx.match[1];
  await ctx.editMessageText("🏠 Property type chunein:", {
    ...buttons(["Room", "Flat", "Hostel"], "TYPE_")
  });
});

bot.action(/^TYPE_(.+)$/, async ctx => {
  await ctx.answerCbQuery();
  states[ctx.from.id].type = ctx.match[1];

  const type = ctx.match[1];
  const ranges = type === "Room"
    ? ["2000-2500", "2500-3000", "3000-3500", "3500-4500"]
    : type === "Flat"
    ? ["3000-4000", "4000-6000", "6000-8000", "8000-10000", "10000-12000"]
    : ["2000-3000", "3000-4000", "4000-5000", "5000-7000"];

  await ctx.editMessageText("💰 Monthly rent range chunein:", {
    ...buttons(ranges, "RENT_", 2)
  });
});

bot.action(/^RENT_(\d+)-(\d+)$/, async ctx => {
  await ctx.answerCbQuery();
  const s = states[ctx.from.id] || {};
  s.minRent = Number(ctx.match[1]);
  s.maxRent = Number(ctx.match[2]);

  await ctx.editMessageText("🔍 Rooms search ho rahe hain...");

  try {
    const rooms = await api("search", {
      area: s.area,
      gender: s.gender,
      property_type: s.type,
      min_rent: s.minRent,
      max_rent: s.maxRent
    });

    if (!rooms || !rooms.length) {
      return ctx.reply("❌ Is range mein abhi room available nahi hai.\n/start se dobara search karein.");
    }

    for (const r of rooms) {
      const caption =
        `🏠 *${r.property_type}*\n` +
        `📍 Area: ${r.area}\n` +
        `👤 Gender: ${r.gender}\n` +
        `🏷️ Type: ${r.subtype || "Other"}\n` +
        `💰 Rent: ₹${r.rent}/month\n\n` +
        `${r.description || ""}\n\n` +
        `🔒 Owner number unlock: ₹${PRICE}`;

      const keyboard = Markup.inlineKeyboard([[
        Markup.button.callback(
          `💳 Pay ₹${PRICE} & Unlock`,
          `PAY_${r.id}`
        )
      ]]);

      if (r.photo_url) {
        await ctx.replyWithPhoto(r.photo_url, {
          caption,
          parse_mode: "Markdown",
          ...keyboard
        });
      } else {
        await ctx.reply(caption, {
          parse_mode: "Markdown",
          ...keyboard
        });
      }
    }
  } catch (e) {
    console.error(e);
    ctx.reply("⚠️ Search mein problem aayi. Thodi der baad try karein.");
  }
});

bot.action(/^PAY_(.+)$/, async ctx => {
  await ctx.answerCbQuery();
  const roomId = ctx.match[1];
  states[ctx.from.id] = {
    ...(states[ctx.from.id] || {}),
    payRoom: roomId
  };

  const link = `upi://pay?pa=${encodeURIComponent(UPI_ID)}&pn=RoomFinder&am=${PRICE}&cu=INR`;

  await ctx.reply(
    `💳 *Payment ₹${PRICE}*\n\n` +
    `UPI ID: \`${UPI_ID}\`\n\n` +
    `[Pay Now](${link})\n\n` +
    `Payment karne ke baad apna 12-digit UTR number bhejein.\n\n` +
    `⚠️ Owner number admin approval ke baad hi milega.`,
    { parse_mode: "Markdown", disable_web_page_preview: true }
  );
});

bot.command("myorders", async ctx => {
  try {
    const rows = await api("myorders", { user_id: ctx.from.id });
    if (!rows.length) return ctx.reply("Abhi koi payment request nahi hai.");

    for (const r of rows) {
      await ctx.reply(
        `Order: ${r.id}\nAmount: ₹${r.amount}\nStatus: ${r.status}`
      );
    }
  } catch (e) {
    ctx.reply("Orders load nahi hue.");
  }
});

bot.command("pending", async ctx => {
  if (ctx.from.id !== ADMIN_ID) return;
  try {
    const rows = await api("pending", { admin_id: ADMIN_ID });
    if (!rows.length) return ctx.reply("Koi pending payment nahi hai.");

    for (const p of rows) {
      await ctx.reply(
        `🧾 Pending Payment\n\nID: ${p.id}\nUTR: ${p.utr}\nUser: ${p.telegram_user_id}\nRoom: ${p.rooms?.area || ""}\n\nApprove: /approve_${p.id}\nReject: /reject_${p.id}`
      );
    }
  } catch (e) {
    ctx.reply("Pending list nahi mili: " + e.message);
  }
});

bot.command("rooms", async ctx => {
  if (ctx.from.id !== ADMIN_ID) return;
  try {
    const rows = await api("rooms", { admin_id: ADMIN_ID });
    for (const r of rows) {
      await ctx.reply(
        `ID: ${r.id}\n${r.area} | ${r.property_type}\nRent: ₹${r.rent}\nAvailable: ${r.is_available}`
      );
    }
  } catch (e) {
    ctx.reply(e.message);
  }
});

bot.hears(/^\/approve_(.+)$/, async ctx => {
  if (ctx.from.id !== ADMIN_ID) return;
  try {
    const result = await api("review", {
      admin_id: ADMIN_ID,
      payment_id: ctx.match[1],
      status: "approved"
    });

    await ctx.telegram.sendMessage(
      result.user_id,
      `✅ Payment approved!\n\n🏠 Area: ${result.room.area}\n💰 Rent: ₹${result.room.rent}\n👤 Owner: ${result.room.owner_name}\n📞 Number: ${result.room.owner_phone}`
    );
    ctx.reply("Approved. Owner number user ko bhej diya gaya.");
  } catch (e) {
    ctx.reply("Approval failed: " + e.message);
  }
});

bot.hears(/^\/reject_(.+)$/, async ctx => {
  if (ctx.from.id !== ADMIN_ID) return;
  try {
    const result = await api("review", {
      admin_id: ADMIN_ID,
      payment_id: ctx.match[1],
      status: "rejected"
    });
    await ctx.telegram.sendMessage(
      result.user_id,
      "❌ Aapki payment request reject kar di gayi hai. Admin se sampark karein."
    );
    ctx.reply("Payment rejected.");
  } catch (e) {
    ctx.reply("Reject failed: " + e.message);
  }
});

bot.command("addroom", async ctx => {
  if (ctx.from.id !== ADMIN_ID) return;
  states[ctx.from.id] = { adding: true, step: 0, values: [] };
  ctx.reply(
    "Room details ek-ek karke bhejein.\n1. Area"
  );
});

bot.on("text", async ctx => {
  const id = ctx.from.id;
  const s = states[id];

  if (!s) return;

  if (s.adding) {
    s.values.push(ctx.message.text.trim());
    const prompts = [
      "2. Gender (Boy/Girl/Family/Other/Any)",
      "3. Property type (Room/Flat/Hostel)",
      "4. Subtype",
      "5. Monthly rent (number only)",
      "6. Description",
      "7. Owner name",
      "8. Owner phone",
      "9. Photo URL (nahi hai to NONE)"
    ];

    s.step++;
    if (s.step < 9) {
      return ctx.reply(prompts[s.step - 1]);
    }

    try {
      const v = s.values;
      const result = await api("add_room", {
        admin_id: ADMIN_ID,
        area: v[0],
        gender: v[1],
        property_type: v[2],
        subtype: v[3],
        rent: Number(v[4]),
        description: v[5],
        owner_name: v[6],
        owner_phone: v[7],
        photo_url: v[8] === "NONE" ? null : v[8]
      });
      delete states[id];
      return ctx.reply("✅ Room add ho gaya!");
    } catch (e) {
      delete states[id];
      return ctx.reply("Room add nahi hua: " + e.message);
    }
  }

  if (s.payRoom) {
    const utr = ctx.message.text.trim();
    if (!/^\d{12}$/.test(utr)) {
      return ctx.reply("⚠️ 12-digit UTR number bhejein.");
    }

    try {
      await api("request_payment", {
        room_id: s.payRoom,
        user_id: id,
        utr
      });

      delete states[id];

      await ctx.reply(
        "✅ UTR submit ho gaya!\n\nAdmin payment check karega. Approval ke baad owner number milega."
      );

      await ctx.telegram.sendMessage(
        ADMIN_ID,
        `🔔 New payment request\nUser: ${id}\nUTR: ${utr}\n\n/pending se approve ya reject karein.`
      );
    } catch (e) {
      ctx.reply("❌ Request submit nahi hui: " + e.message);
    }
  }
});

app.get("/", (_, res) => res.send("Room Finder Allahabad Bot Active"));
app.listen(process.env.PORT || 3000, () => console.log("Server started"));

bot.launch().then(() => console.log("Bot started"));

process.once("SIGINT", () => bot.stop("SIGINT"));
process.once("SIGTERM", () => bot.stop("SIGTERM"));
    

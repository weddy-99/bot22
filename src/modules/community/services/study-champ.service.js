"use strict";

const { randomBytes } = require("node:crypto");
const {
  ActionRowBuilder,
  AttachmentBuilder,
  ButtonBuilder,
  ButtonStyle,
  ContainerBuilder,
  MediaGalleryBuilder,
  MediaGalleryItemBuilder,
  MessageFlags,
} = require("discord.js");
const { DomainRuleError } = require("../../../app/errors/errors");
const { buildCustomId } = require("../../../interactions/custom-id");
const { closeStudyChampRenderer, renderStudyChamp } = require("./study-champ-renderer");

const COLLECTION = "study_champ_boards";
const DAY_TOTAL = "الإجمالي";
const HEADERS = ["Rank", "UserId", "Username", "Tag", "Day", "TotalTime"];
const MAX_ATTACHMENT_BYTES = 2 * 1024 * 1024;
const TOP_COUNT = 10;
const USER_ID_PATTERN = /^\d{17,20}$/;
const CAIRO_TIME_ZONE = "Africa/Cairo";
const MONTHS = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
const FLAME_SVG =
  '<svg class="emo" viewBox="0 0 24 30"><path d="M12 1c1 5 7 8 7 16a7.5 7.5 0 0 1-15 0c0-4 2-6 3.5-8 .3 2.5 1.5 4 3 4.5C9.5 9 11 5 12 1z" fill="#ff8a3d"/><path d="M12 13c.6 3 4 4.5 4 8.5a4 4 0 0 1-8 0c0-2.4 1.4-3.6 2.4-4.6.2 1.3.9 2 1.7 2.2-.6-2.2-.4-4.1-.1-6.1z" fill="#ffd27a"/></svg>';

class StudyChampService {
  constructor(app) {
    this.app = app;
  }

  async collection() {
    return this.app.mongo.collection(COLLECTION);
  }

  async createBoard({ interaction, responder, attachment }) {
    responder.useComponentsV2();
    const { rows, ranking } = parseStudyChampCsv(await downloadAttachment(attachment));
    const topRows = ranking.slice(0, TOP_COUNT);
    const datesEn = computeDateRange();
    const entries = await resolveEntries({
      guild: interaction.guild,
      client: interaction.client,
      topRows,
    });
    const boardId = randomBytes(8).toString("hex");
    const fileName = `studyandchill-top10-${datesSlug(datesEn)}.png`;
    const image = await renderStudyChamp({ datesEn, entries });
    await responder.reply({
      ...buildBoardPayload({ boardId, fileName, image }),
      visibility: "public",
    });

    const message = await interaction.fetchReply();
    const now = new Date();
    const collection = await this.collection();
    await collection.insertOne({
      _id: boardId,
      guild_id: interaction.guild.id,
      channel_id: message.channelId ?? interaction.channelId,
      message_id: message.id,
      created_by: interaction.user.id,
      created_at: now,
      updated_at: now,
      dates_en: datesEn,
      rows,
      top_ids: topRows.map((row) => row.user_id),
    });
    return boardId;
  }

  async prepareEdit({ boardId, input }) {
    const doc = await (await this.collection()).findOne({ _id: boardId });
    if (!doc) throw new DomainRuleError("بورد تحدي المذاكرة مش موجود أو اتمسح.");
    const rows = Array.isArray(doc.rows) ? doc.rows : [];
    const ids = parseBoardIds(input, rows);
    return { doc, ranking: rankRows(rows.filter((row) => ids.includes(row.user_id))) };
  }

  async applyEdit({ interaction, boardId, doc, ranking }) {
    const entries = await resolveEntries({
      guild: interaction.guild,
      client: interaction.client,
      topRows: ranking,
    });
    const fileName = `studyandchill-top10-${datesSlug(doc.dates_en)}.png`;
    const image = await renderStudyChamp({ datesEn: doc.dates_en, entries });
    const payload = buildBoardPayload({ boardId, fileName, image });
    await interaction.editReply({
      components: payload.components,
      files: payload.files,
      attachments: [],
    });
    const collection = await this.collection();
    await collection.updateOne(
      { _id: boardId },
      { $set: { top_ids: ranking.map((row) => row.user_id), updated_at: new Date() } },
    );
  }

  async stop() {
    await closeStudyChampRenderer();
  }
}

function parseCsv(text) {
  const source = String(text ?? "").replace(/^\uFEFF/, "");
  const rows = [];
  let row = [];
  let field = "";
  let inQuotes = false;

  for (let index = 0; index < source.length; index += 1) {
    const character = source[index];
    if (inQuotes) {
      if (character === '"') {
        if (source[index + 1] === '"') {
          field += '"';
          index += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += character;
      }
    } else if (character === '"') {
      inQuotes = true;
    } else if (character === ",") {
      row.push(field);
      field = "";
    } else if (character === "\n") {
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else if (character === "\r") {
      if (source[index + 1] !== "\n") {
        row.push(field);
        rows.push(row);
        row = [];
        field = "";
      }
    } else {
      field += character;
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  return rows.filter((row) => !(row.length === 1 && row[0].trim() === ""));
}

function parseStudyChampCsv(input) {
  const table = parseCsv(Buffer.isBuffer(input) ? input.toString("utf8") : input);
  if (table.length === 0) throw new DomainRuleError("ملف الـ CSV فاضي.");

  const header = table[0];
  if (header.length !== HEADERS.length || !HEADERS.every((name, index) => header[index] === name)) {
    throw new DomainRuleError(`أعمدة الـ CSV مش مطابقة. المطلوب: ${HEADERS.join(", ")}`);
  }

  const rows = [];
  const problems = [];
  table.slice(1).forEach((fields, index) => {
    if (fields.length !== HEADERS.length) {
      problems.push(`صف ${index + 1}: عدد الأعمدة ${fields.length} مش ${HEADERS.length}`);
      return;
    }
    const [rawRank, rawUserId, username, , day, rawTotal] = fields;
    if (String(day).trim() !== DAY_TOTAL) return;
    if (!USER_ID_PATTERN.test(rawUserId)) {
      problems.push(`صف ${index + 1}: الـ UserId "${rawUserId}" مش صالح`);
      return;
    }
    const totalTime = Number(rawTotal);
    if (String(rawTotal).trim() === "" || !Number.isFinite(totalTime)) {
      problems.push(`صف ${index + 1}: TotalTime "${rawTotal}" مش رقم صالح`);
      return;
    }
    const rank = Number.parseInt(rawRank, 10);
    rows.push({
      user_id: rawUserId,
      username: username || rawUserId,
      minutes: Math.round(totalTime),
      rank: Number.isFinite(rank) ? rank : index + 1,
    });
  });

  if (problems.length > 0) {
    throw new DomainRuleError(`الـ CSV فيه صفوف مش صالحة:\n${problems.join("\n")}`);
  }
  if (rows.length < TOP_COUNT) {
    throw new DomainRuleError(
      `الملف فيه ${rows.length} صف صالح بس — محتاج ${TOP_COUNT} على الأقل.`,
    );
  }

  return { rows, ranking: rankRows(rows) };
}

function rankRows(rows) {
  return [...rows].sort((a, b) => b.minutes - a.minutes || a.rank - b.rank);
}

function parseBoardIds(input, rows) {
  const known = new Set((rows ?? []).map((row) => row.user_id));
  const lines = String(input ?? "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  const problems = [];
  const ids = [];

  lines.forEach((line, index) => {
    const match = line.match(/\d{17,20}/);
    if (!match) {
      problems.push(`السطر ${index + 1}: مفيش ID صالح`);
      return;
    }
    if (!known.has(match[0])) {
      problems.push(`السطر ${index + 1}: العضو ${match[0]} مش موجود في الـ CSV`);
      return;
    }
    ids.push(match[0]);
  });

  const seen = new Set();
  const duplicates = new Set();
  for (const id of ids) {
    if (seen.has(id)) duplicates.add(id);
    seen.add(id);
  }
  for (const id of duplicates) problems.push(`العضو ${id} مكرر أكتر من مرة`);

  if (problems.length > 0) {
    throw new DomainRuleError(`مش هعدل الصورة:\n${problems.join("\n")}`);
  }
  if (ids.length !== TOP_COUNT) {
    throw new DomainRuleError(`لازم تحط ${TOP_COUNT} IDs بالظبط — وصلني ${ids.length}.`);
  }
  return ids;
}

function cairoDateParts(now) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: CAIRO_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const value = (type) => Number(parts.find((part) => part.type === type).value);
  return { year: value("year"), month: value("month"), day: value("day") };
}

function computeDateRange(now = new Date()) {
  const today = cairoDateParts(now);
  const todayUtc = Date.UTC(today.year, today.month - 1, today.day);
  const end = new Date(todayUtc - 86_400_000);
  const start = new Date(todayUtc - 7 * 86_400_000);
  const startMonth = MONTHS[start.getUTCMonth()];
  const endMonth = MONTHS[end.getUTCMonth()];
  if (startMonth === endMonth) {
    return `${start.getUTCDate()}–${end.getUTCDate()} ${endMonth}`;
  }
  return `${start.getUTCDate()} ${startMonth}–${end.getUTCDate()} ${endMonth}`;
}

function datesSlug(datesEn) {
  return datesEn.toLowerCase().replace(/–/g, "-").replace(/\s+/g, "-");
}

function escapeHtml(value) {
  return String(value).replace(
    /[&<>"']/g,
    (character) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character],
  );
}

function formatNameHtml(name) {
  return escapeHtml(name).replace(/🔥/g, FLAME_SVG);
}

async function downloadAttachment(attachment) {
  const looksCsv = /\.csv$/i.test(attachment?.name ?? "") || attachment?.contentType === "text/csv";
  if (!looksCsv) throw new DomainRuleError("الملف لازم يكون CSV (.csv أو text/csv).");
  if (!attachment?.size || attachment.size > MAX_ATTACHMENT_BYTES) {
    throw new DomainRuleError("حجم ملف الـ CSV لازم يكون 2 MB أو أقل.");
  }
  let response;
  try {
    response = await fetch(attachment.url, { signal: AbortSignal.timeout(15_000) });
  } catch {
    throw new DomainRuleError("مقدرتش أحمّل ملف الـ CSV.");
  }
  if (!response.ok) throw new DomainRuleError("مقدرتش أحمّل ملف الـ CSV.");
  const buffer = Buffer.from(await response.arrayBuffer());
  if (buffer.length > MAX_ATTACHMENT_BYTES) {
    throw new DomainRuleError("حجم ملف الـ CSV لازم يكون 2 MB أو أقل.");
  }
  return buffer;
}

async function resolveEntries({ guild, client, topRows }) {
  let members = new Map();
  try {
    const fetched = await guild.members.fetch({ user: topRows.map((row) => row.user_id) });
    members = new Map([...fetched.values()].map((member) => [member.id, member]));
  } catch {
    members = new Map();
  }

  return Promise.all(
    topRows.map(async (row) => {
      const member = members.get(row.user_id) ?? null;
      let name = member?.displayName ?? null;
      let avatarUrl = null;
      let hasAvatar = false;

      if (member) {
        hasAvatar = Boolean(member.user?.avatar);
        avatarUrl = member.displayAvatarURL({ extension: "png", size: 256, forceStatic: true });
      } else {
        const user = await client.users.fetch(row.user_id).catch(() => null);
        if (user) {
          name = user.globalName ?? user.username ?? null;
          hasAvatar = Boolean(user.avatar);
          avatarUrl = user.displayAvatarURL({ extension: "png", size: 256, forceStatic: true });
        }
      }

      const avatarSrc = hasAvatar && avatarUrl ? await downloadAvatar(avatarUrl) : null;
      return { nameHtml: formatNameHtml(name || row.username), minutes: row.minutes, avatarSrc };
    }),
  );
}

async function downloadAvatar(url) {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(10_000) });
    if (!response.ok) return null;
    const contentType = (response.headers.get("content-type") ?? "").split(";")[0];
    if (!contentType.startsWith("image/")) return null;
    const buffer = Buffer.from(await response.arrayBuffer());
    if (buffer.length === 0) return null;
    return `data:${contentType};base64,${buffer.toString("base64")}`;
  } catch {
    return null;
  }
}

function buildBoardPayload({ boardId, fileName, image }) {
  const container = new ContainerBuilder()
    .setAccentColor(0x9d581a)
    .addMediaGalleryComponents(
      new MediaGalleryBuilder().addItems(
        new MediaGalleryItemBuilder().setURL(`attachment://${fileName}`),
      ),
    )
    .addActionRowComponents(
      new ActionRowBuilder().addComponents(
        new ButtonBuilder()
          .setStyle(ButtonStyle.Secondary)
          .setLabel("تعديل الأشخاص")
          .setEmoji("✏️")
          .setCustomId(
            buildCustomId({
              module: "community",
              feature: "studychamp",
              action: "edit_prompt",
              payload: boardId,
            }),
          ),
      ),
    );

  return {
    allowedMentions: { parse: [] },
    components: [container],
    files: [new AttachmentBuilder(image, { name: fileName })],
    flags: MessageFlags.IsComponentsV2,
  };
}

module.exports = {
  StudyChampService,
  computeDateRange,
  datesSlug,
  formatNameHtml,
  parseBoardIds,
  parseCsv,
  parseStudyChampCsv,
  rankRows,
};

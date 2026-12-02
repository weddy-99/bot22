const { MessageFlags } = require("discord.js");

function stripFlagsForEdit(payload) {
  if (!payload || typeof payload !== "object") return payload;
  const { flags, ...rest } = payload;
  // A deferred callback can only carry EPHEMERAL, so the message becomes V2 on this edit.
  if (!(messageFlagBits(flags) & MessageFlags.IsComponentsV2)) return rest;
  return { ...rest, flags: MessageFlags.IsComponentsV2 };
}

class InteractionResponder {
  constructor(interaction) {
    this.interaction = interaction;
    this.pending = Promise.resolve();
    this.deferMode = null;
    this.forceAcknowledged = false;
    this.componentsV2 = false;
    this.raw = {
      deferReply: interaction.deferReply?.bind(interaction),
      deferUpdate: interaction.deferUpdate?.bind(interaction),
      editReply: interaction.editReply?.bind(interaction),
      followUp: interaction.followUp?.bind(interaction),
      reply: interaction.reply?.bind(interaction),
      update: interaction.update?.bind(interaction),
    };
  }

  get acknowledged() {
    return this.interaction.deferred || this.interaction.replied || this.forceAcknowledged;
  }

  useComponentsV2() {
    this.componentsV2 = true;
  }

  async defer(visibility) {
    await this.serialized(async () => {
      if (this.acknowledged) return;
      this.deferMode = "reply";
      const flags =
        (visibility === "private" ? MessageFlags.Ephemeral : 0) |
        (this.componentsV2 ? MessageFlags.IsComponentsV2 : 0);
      try {
        await this.raw.deferReply(flags ? { flags } : {});
      } catch (error) {
        if (error.code === 10062 || error.code === 10008) {
          this.forceAcknowledged = true;
        } else {
          throw error;
        }
      }
    });
  }

  async deferUpdate() {
    await this.serialized(async () => {
      if (this.acknowledged) return;
      try {
        if (!this.raw.deferUpdate) {
          this.deferMode = "reply";
          await this.raw.deferReply({
            flags: MessageFlags.Ephemeral | MessageFlags.IsComponentsV2,
          });
          return;
        }
        this.deferMode = "update";
        await this.raw.deferUpdate();
      } catch (error) {
        if (error.code === 10062 || error.code === 10008) {
          this.forceAcknowledged = true;
        } else {
          throw error;
        }
      }
    });
  }

  async reply(payload) {
    await this.serialized(async () => {
      const { reply, privateReply } = normalizeReplyPayload(payload);
      try {
        if (this.interaction.deferred && this.deferMode !== "update") {
          await this.raw.editReply(stripFlagsForEdit(reply));
          return;
        }
        if (this.interaction.deferred && this.deferMode === "update") {
          await this.raw.followUp(privateReply ? withEphemeral(reply) : reply);
          return;
        }
        if (this.interaction.replied) {
          await this.raw.followUp(privateReply ? withEphemeral(reply) : reply);
          return;
        }
        await this.raw.reply(privateReply ? withEphemeral(reply) : reply);
      } catch (error) {
        if (error.code === 10062 || error.code === 10008) {
          this.forceAcknowledged = true;
        } else {
          throw error;
        }
      }
    });
  }

  async update(payload) {
    await this.serialized(async () => {
      const converted = convertToConcert(payload);
      try {
        if (this.interaction.deferred || this.interaction.replied) {
          await this.raw.editReply(stripFlagsForEdit(converted));
          return;
        }
        await this.raw.update(stripFlagsForEdit(converted));
      } catch (error) {
        if (error.code === 10062 || error.code === 10008) {
          this.forceAcknowledged = true;
        } else {
          throw error;
        }
      }
    });
  }

  bindInteractionMethods() {
    if (this.interaction.__tempVcResponderBound) return;
    Object.defineProperty(this.interaction, "__tempVcResponderBound", { value: true });
    if (this.raw.reply) this.interaction.reply = (payload) => this.reply(payload);
    if (this.raw.update) this.interaction.update = (payload) => this.update(payload);
  }

  async serialized(operation) {
    const result = this.pending.then(operation, operation);
    this.pending = result.catch(() => undefined);
    await result;
  }
}

function convertToConcert(payload) {
  if (!payload) return payload;

  const { ContainerBuilder, TextDisplayBuilder, MessageFlags } = require("discord.js");

  // If payload is a string, wrap it in a transparent container
  if (typeof payload === "string") {
    const container = new ContainerBuilder().addTextDisplayComponents(
      new TextDisplayBuilder().setContent(payload),
    );
    return {
      flags: MessageFlags.IsComponentsV2,
      components: [container],
    };
  }

  // If it's already a Components V2 payload, don't double wrap
  const isAlreadyV2 = Boolean(
    payload.flags !== undefined &&
    Number(payload.flags?.bitfield ?? payload.flags) & MessageFlags.IsComponentsV2,
  );
  if (isAlreadyV2) return payload;

  const newPayload = { ...payload };

  // If it has content and no embeds, wrap in a transparent container
  if (newPayload.content && (!newPayload.embeds || newPayload.embeds.length === 0)) {
    const container = new ContainerBuilder().addTextDisplayComponents(
      new TextDisplayBuilder().setContent(newPayload.content),
    );
    newPayload.components = [container, ...(newPayload.components || [])];
    newPayload.flags =
      Number(newPayload.flags?.bitfield ?? newPayload.flags ?? 0) | MessageFlags.IsComponentsV2;
    delete newPayload.content;
  }
  // If it has embeds, translate them to containers
  else if (Array.isArray(newPayload.embeds) && newPayload.embeds.length > 0) {
    const containers = [];
    let mergedContent = newPayload.content || "";

    for (const embed of newPayload.embeds) {
      const markdown = convertEmbedToMarkdown(embed);
      const text = mergedContent ? `${mergedContent}\n\n${markdown}` : markdown;
      mergedContent = ""; // Clear for subsequent embeds

      const rawColor = embed.color ?? embed.data?.color;
      const accentColor = resolveConcertColor(rawColor);

      const container = new ContainerBuilder().addTextDisplayComponents(
        new TextDisplayBuilder().setContent(text),
      );

      if (accentColor !== null) {
        container.setAccentColor(accentColor);
      }

      containers.push(container);
    }

    newPayload.components = [...containers, ...(newPayload.components || [])];
    newPayload.flags =
      Number(newPayload.flags?.bitfield ?? newPayload.flags ?? 0) | MessageFlags.IsComponentsV2;
    delete newPayload.content;
    delete newPayload.embeds;
  }

  return newPayload;
}

function convertEmbedToMarkdown(embed) {
  const parts = [];
  const embedData = embed.data ?? embed;

  if (embedData.author?.name) {
    parts.push(`**👤 ${embedData.author.name}**`);
  }
  if (embedData.title) {
    parts.push(
      embedData.url ? `## 🔗 [${embedData.title}](${embedData.url})` : `## 📋 ${embedData.title}`,
    );
  }
  if (embedData.description) {
    parts.push(embedData.description);
  }
  if (Array.isArray(embedData.fields) && embedData.fields.length > 0) {
    parts.push("");
    for (const field of embedData.fields) {
      parts.push(`**🔹 ${field.name}**\n${field.value}\n`);
    }
  }
  if (embedData.footer?.text) {
    parts.push(`*✍️ ${embedData.footer.text}*`);
  }
  return parts.join("\n");
}

function resolveConcertColor(embedColor) {
  if (!embedColor) return null;
  const numColor =
    typeof embedColor === "string" ? parseInt(embedColor.replace("#", ""), 16) : Number(embedColor);
  if (!Number.isFinite(numColor)) return null;

  // Discord neutral background colors and standard blurple are transparent/clean
  const neutralColors = [0x5865f2, 0x2b2d31, 0x2f3136, 0x36393f, 0x18191c, 0];
  if (neutralColors.includes(numColor)) {
    return null;
  }

  return numColor;
}

function normalizeReplyPayload(payload) {
  const { visibility, ephemeral, flags, ...reply } = payload;
  if (flags !== undefined) reply.flags = flags;
  const privateReply =
    visibility === "private" || ephemeral === true || hasMessageFlag(flags, MessageFlags.Ephemeral);

  const converted = convertToConcert(reply);
  return { reply: converted, privateReply };
}

function withEphemeral(payload) {
  return { ...payload, flags: combineMessageFlags(payload.flags, MessageFlags.Ephemeral) };
}

function hasMessageFlag(flags, flag) {
  return Boolean(messageFlagBits(flags) & flag);
}

function combineMessageFlags(flags, flag) {
  return messageFlagBits(flags) | flag;
}

function messageFlagBits(flags) {
  if (flags === undefined || flags === null) return 0;
  const value = Number(flags?.bitfield ?? flags);
  return Number.isFinite(value) ? value : 0;
}

module.exports = { InteractionResponder, convertToConcert };

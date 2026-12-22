const { ChannelType, PermissionFlagsBits, SlashCommandBuilder } = require("discord.js");
const { PermissionError } = require("../../../../app/errors/errors");
const {
  DEFAULT_GRACE_SECONDS,
  MAX_GRACE_SECONDS,
  MIN_GRACE_SECONDS,
  clampGrace,
} = require("../../utils/camera-gate-machine");
const { legacyT } = require("../../utils/panel");
const { tempVoiceCommand } = require("../../utils/legacy-commands");

const definition = new SlashCommandBuilder()
  .setName("camera")
  .setDescription("Set the voice room where the camera must stay on")
  .addChannelOption((option) =>
    option
      .setName("channel")
      .setDescription("Voice channel that requires an open camera")
      .addChannelTypes(ChannelType.GuildVoice),
  )
  .addIntegerOption((option) =>
    option
      .setName("grace")
      .setDescription("Seconds allowed with the camera off before removal")
      .setMinValue(MIN_GRACE_SECONDS)
      .setMaxValue(MAX_GRACE_SECONDS),
  )
  .addBooleanOption((option) =>
    option.setName("off").setDescription("Turn the camera requirement off"),
  );

module.exports = tempVoiceCommand(
  definition,
  async ({ app, interaction, responder }) => {
    if (!interaction.member.permissions.has(PermissionFlagsBits.Administrator)) {
      throw new PermissionError(legacyT(interaction, "errors.permission_denied"));
    }
    const guild = interaction.guild;
    const tempVoice = app.services.tempVoice;
    const config = await tempVoice.config(guild.id);
    if (!config) throw new PermissionError(legacyT(interaction, "camera.not_configured"));

    const channel = interaction.options.getChannel("channel");
    const graceInput = interaction.options.getInteger("grace");
    const turnOff = interaction.options.getBoolean("off");

    if (turnOff) {
      await saveCameraConfig(tempVoice, guild, { cameraChannelId: null });
      await responder.reply({
        content: legacyT(interaction, "camera.off"),
        visibility: "private",
      });
      return;
    }

    if (!channel) {
      const current = config.cameraChannelId
        ? await resolveChannel(guild, config.cameraChannelId)
        : null;
      await responder.reply({
        content: current
          ? legacyT(interaction, "camera.status", {
              channel: current.toString(),
              seconds: clampGrace(config.cameraGraceSeconds ?? DEFAULT_GRACE_SECONDS),
            })
          : legacyT(interaction, "camera.no_room"),
        visibility: "private",
      });
      return;
    }

    if (channel.type !== ChannelType.GuildVoice) {
      throw new PermissionError(legacyT(interaction, "camera.not_voice"));
    }
    if (channel.id === config.creatorChannelId) {
      throw new PermissionError(legacyT(interaction, "camera.creator_channel"));
    }
    if (await tempVoice.room(channel.id)) {
      throw new PermissionError(legacyT(interaction, "camera.temp_room"));
    }

    const grace = clampGrace(graceInput ?? config.cameraGraceSeconds ?? DEFAULT_GRACE_SECONDS);
    await saveCameraConfig(tempVoice, guild, {
      cameraChannelId: channel.id,
      cameraGraceSeconds: grace,
    });
    await responder.reply({
      content: legacyT(interaction, "camera.set", { channel: channel.toString(), seconds: grace }),
      visibility: "private",
    });
  },
  {
    requiredUserPermissions: [PermissionFlagsBits.Administrator],
    requiredBotPermissions: [PermissionFlagsBits.ManageChannels, PermissionFlagsBits.MoveMembers],
    defaultVisibility: "private",
    examples: ["/camera channel:#Camera room grace:60", "/camera off"],
  },
);

async function saveCameraConfig(tempVoice, guild, values) {
  const updated = await tempVoice.repository.updateConfig(guild.id, values);
  tempVoice.configs.set(guild.id, updated);
  return updated;
}

async function resolveChannel(guild, channelId) {
  const cached = guild.channels?.cache?.get?.(channelId);
  if (cached) return cached;
  if (!guild.channels?.fetch) return null;
  return guild.channels.fetch(channelId).catch(() => null);
}

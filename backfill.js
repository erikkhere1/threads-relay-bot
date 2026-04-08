console.log('Backfill starting...');
require('dotenv').config({ path: './env' });
const { Client, GatewayIntentBits } = require('discord.js');

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent
  ]
});

const SOURCE_CHANNEL_ID = process.env.SOURCE_CHANNEL_ID;
const TARGET_CHANNEL_ID = process.env.TARGET_CHANNEL_ID;

async function getOrCreateWebhook(channel) {
  const webhooks = await channel.fetchWebhooks();
  let webhook = webhooks.find(wh => wh.owner && wh.owner.id === client.user.id);
  if (!webhook) {
    webhook = await channel.createWebhook({
      name: 'Relay Webhook',
      avatar: client.user.displayAvatarURL()
    });
  }
  return webhook;
}

async function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

client.on('clientReady', async () => {
  console.log(`Logged in as ${client.user.tag}`);

  const sourceChannel = await client.channels.fetch(SOURCE_CHANNEL_ID);
  const targetChannel = await client.channels.fetch(TARGET_CHANNEL_ID);

  if (!sourceChannel || !targetChannel) {
    console.error('Could not fetch one or both channels. Check your channel IDs.');
    process.exit(1);
  }

  const webhook = await getOrCreateWebhook(targetChannel);

  // Fetch all messages in batches of 100 (Discord API limit)
  let allMessages = [];
  let lastId = null;

  console.log('Fetching message history...');
  while (true) {
    const options = { limit: 100 };
    if (lastId) options.before = lastId;

    const batch = await sourceChannel.messages.fetch(options);
    if (batch.size === 0) break;

    allMessages.push(...batch.values());
    lastId = batch.last().id;
    console.log(`Fetched ${allMessages.length} messages so far...`);

    if (batch.size < 100) break;
    await sleep(1000); // avoid rate limiting
  }

  // Reverse so oldest messages are posted first
  allMessages.reverse();
  console.log(`Total messages to relay: ${allMessages.length}`);

  let count = 0;
  for (const message of allMessages) {
    // Skip empty messages with no attachments
    if (!message.content && message.attachments.size === 0) continue;

    const files = message.attachments.map(a => a.url);

    try {
      await webhook.send({
        content: message.content || null,
        username: message.author.username,
        avatarURL: message.author.displayAvatarURL(),
        files: files
      });
      count++;
      console.log(`[${count}/${allMessages.length}] Relayed from ${message.author.username}`);
    } catch (err) {
      console.error(`[ERROR] Failed to relay message ${message.id}:`, err.message);
    }

    // Small delay between messages to avoid rate limiting
    await sleep(500);
  }

  console.log(`\nBackfill complete! ${count} messages relayed.`);
  process.exit(0);
});

client.login(process.env.DISCORD_TOKEN);

import express from 'express';
import fetch from 'node-fetch';

const app = express();
app.use(express.json());

const CONFIG = {
  VAPI_API_KEY: process.env.VAPI_API_KEY,
  TELEGRAM_BOT_TOKEN: process.env.TELEGRAM_BOT_TOKEN,
  TELEGRAM_CHAT_ID: process.env.TELEGRAM_CHAT_ID, // Your Telegram chat ID
  PORT: process.env.PORT || 3334
};

// Store pending questions
const pendingQuestions = new Map();

// Webhook endpoint for Vapi tool calls
app.post('/vapi', async (req, res) => {
  try {
    const { call, tool } = req.body;
    
    if (tool?.function?.name === 'ask_human') {
      const { question, context } = tool.function.arguments;
      const questionId = `q_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
      
      console.log(`[${questionId}] Received question: ${question}`);
      
      // Send question to Telegram
      const telegramText = `📞 Question from call:\n\n**${question}**\n\n${context ? `Context: ${context}\n\n` : ''}Reply to this message to answer.`;
      
      const telegramResponse = await fetch(`https://api.telegram.org/bot${CONFIG.TELEGRAM_BOT_TOKEN}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id: CONFIG.TELEGRAM_CHAT_ID,
          text: telegramText,
          parse_mode: 'Markdown'
        })
      });
      
      const telegramResult = await telegramResponse.json();
      if (!telegramResult.ok) {
        console.error('Failed to send Telegram message:', telegramResult);
        return res.json({ result: "Sorry, I couldn't get that information right now." });
      }
      
      const messageId = telegramResult.result.message_id;
      
      // Store the question and start polling
      pendingQuestions.set(questionId, {
        telegramMessageId: messageId,
        question,
        timestamp: Date.now()
      });
      
      // Poll for response
      const answer = await pollForAnswer(questionId, messageId);
      pendingQuestions.delete(questionId);
      
      return res.json({ result: answer });
    }
    
    res.json({ result: "Tool not recognized" });
    
  } catch (error) {
    console.error('Webhook error:', error);
    res.json({ result: "Sorry, there was an error getting that information." });
  }
});

async function pollForAnswer(questionId, telegramMessageId) {
  const maxWaitTime = 120000; // 2 minutes
  const pollInterval = 2000; // 2 seconds
  const startTime = Date.now();
  
  while (Date.now() - startTime < maxWaitTime) {
    try {
      // Check for replies to our message
      const updatesResponse = await fetch(`https://api.telegram.org/bot${CONFIG.TELEGRAM_BOT_TOKEN}/getUpdates?offset=-10&limit=10`);
      const updates = await updatesResponse.json();
      
      if (updates.ok && updates.result) {
        for (const update of updates.result) {
          const message = update.message;
          if (message?.reply_to_message?.message_id === telegramMessageId) {
            console.log(`[${questionId}] Got answer: ${message.text}`);
            return message.text;
          }
        }
      }
      
      await new Promise(resolve => setTimeout(resolve, pollInterval));
    } catch (error) {
      console.error('Polling error:', error);
    }
  }
  
  console.log(`[${questionId}] Timeout waiting for answer`);
  return "I didn't get a response in time. Let me continue without that information.";
}

// Health check endpoint
app.get('/health', (req, res) => {
  res.json({ status: 'ok', timestamp: Date.now() });
});

app.listen(CONFIG.PORT, () => {
  console.log(`Vapi webhook proxy listening on port ${CONFIG.PORT}`);
});
export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });
  const key = String(process.env.GEMINI_API_KEY || "").trim();
  if (!key) return res.status(503).json({ error: "AI is not configured yet" });

  const mode = String(req.body?.mode || "questions");
  const image = String(req.body?.image || "");
  const mime = String(req.body?.mime || "image/jpeg");
  const subject = String(req.body?.subject || "").slice(0, 100);
  const count = Math.min(20, Math.max(3, parseInt(req.body?.count || "10", 10) || 10));
  const material = String(req.body?.material || "").slice(0, 12000);
  const question = String(req.body?.question || "").slice(0, 1000);
  const history = String(req.body?.history || "").slice(0, 8000);

  let prompt;
  if (mode === "chat") {
    if (!question) return res.status(400).json({ error: "Missing question" });
    prompt = `אתה מורה פרטי סבלני לתלמידים בישראל. התלמיד לומד למבחן מהחומר הבא ועכשיו שואל אותך שאלה. ענה בעברית פשוטה וברורה, קצר אבל שלם, עם דוגמה אם זה עוזר. אם התשובה לא בחומר, אמור זאת ואז ענה מהידע שלך.

החומר:
${material || "לא נשמר חומר"}

השיחה עד עכשיו:
${history}

שאלת התלמיד: ${question}`;
  } else {
    if (!image) return res.status(400).json({ error: "Missing image" });
    prompt = `אתה מורה פרטי לתלמידים בישראל. בתמונה יש חומר למבחן${subject ? " בנושא " + subject : ""}. קרא את כל החומר מהתמונה בעיון.

החזר JSON בלבד, בלי טקסט נוסף, במבנה הזה:
{"material":"סיכום קצר וברור של החומר מהתמונה, בנקודות, בעברית פשוטה","questions":[{"q":"שאלה","options":["אפשרות 1","אפשרות 2","אפשרות 3","אפשרות 4"],"correct":0,"explain":"הסבר קצר למה זו התשובה הנכונה"}]}

צור בדיוק ${count} שאלות אמריקאיות מהחומר שבתמונה בלבד. correct הוא מספר האפשרות הנכונה מ-0 עד 3. ערבב את מיקום התשובה הנכונה. שאלות ברמות קושי שונות, בעברית פשוטה. אם התמונה לא קריאה או אין בה חומר לימודי, החזר {"material":"","questions":[],"error":"לא הצלחתי לקרוא חומר מהתמונה, נסה תמונה ברורה יותר"}`;
  }

  const parts = [{ text: prompt }];
  if (mode !== "chat" && image) parts.push({ inline_data: { mime_type: mime, data: image } });

  try {
    const response = await fetch(
      "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent",
      {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": key },
        body: JSON.stringify({
          contents: [{ parts }],
          generationConfig: mode === "chat"
            ? { temperature: 0.4, maxOutputTokens: 2000 }
            : { temperature: 0.4, maxOutputTokens: 16000, responseMimeType: "application/json", responseSchema: { type: "OBJECT", properties: { material: { type: "STRING" }, error: { type: "STRING" }, questions: { type: "ARRAY", items: { type: "OBJECT", properties: { q: { type: "STRING" }, options: { type: "ARRAY", items: { type: "STRING" } }, correct: { type: "INTEGER" }, explain: { type: "STRING" } }, required: ["q", "options", "correct", "explain"] } } }, required: ["material", "questions"] } }
        })
      }
    );
    const data = await response.json();
    if (!response.ok) return res.status(502).json({ error: "AI provider error", detail: String(data?.error?.message || "").slice(0, 300) });
    const text = data?.candidates?.[0]?.content?.parts?.map(p => p.text || "").join("\n").trim();
    if (!text) return res.status(502).json({ error: "Empty AI response" });
    if (mode === "chat") return res.status(200).json({ answer: text });
    let jsonText = text.replace(/^```json\s*/i, "").replace(/```\s*$/, "").trim();
    const start = jsonText.indexOf("{"), end = jsonText.lastIndexOf("}");
    if (start > 0 || (end >= 0 && end < jsonText.length - 1)) jsonText = jsonText.slice(start, end + 1);
    try {
      const parsed = JSON.parse(jsonText);
      return res.status(200).json(parsed);
    } catch {
      return res.status(502).json({ error: "AI returned invalid format", detail: text.slice(0, 300) });
    }
  } catch (e) {
    return res.status(502).json({ error: "AI request failed", detail: String(e && e.message || e).slice(0, 300) });
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/api/advice') {
      if (request.method !== 'POST') return Response.json({ error: 'Use POST.' }, { status: 405, headers: { Allow: 'POST' } });
      let input;
      try { input = await request.json(); } catch { return Response.json({ error: 'Expected JSON request body.' }, { status: 400 }); }
      const units = Number(input?.units);
      const total = Number(input?.estimatedTotal);
      const allowedStates = new Set(['Andaman and Nicobar Islands','Andhra Pradesh','Arunachal Pradesh','Assam','Bihar','Chandigarh','Chhattisgarh','Dadra and Nagar Haveli and Daman and Diu','Delhi','Goa','Gujarat','Haryana','Himachal Pradesh','Jammu and Kashmir','Jharkhand','Karnataka','Kerala','Ladakh','Lakshadweep','Madhya Pradesh','Maharashtra','Manipur','Meghalaya','Mizoram','Nagaland','Odisha','Puducherry','Punjab','Rajasthan','Sikkim','Tamil Nadu','Telangana','Tripura','Uttar Pradesh','Uttarakhand','West Bengal']);
      if (!Number.isSafeInteger(units) || units < 0 || !Number.isFinite(total) || total < 0 || !allowedStates.has(input?.state) || !['domestic','commercial'].includes(input?.category)) return Response.json({ error: 'Invalid estimate details.' }, { status: 400 });
      if (!env.AI) return Response.json({ error: 'Workers AI is not enabled for this deployment.' }, { status: 503 });
      try {
        const result = await env.AI.run('@cf/meta/llama-3.1-8b-instruct', {
          messages: [
            { role: 'system', content: 'You are an electricity-efficiency assistant for India. Give 3 concise, practical, safe energy-saving suggestions. Do not claim to know the user\'s tariff, live grid conditions, or exact savings. Do not provide electrical repair instructions. Explicitly say actual bills depend on the local DISCOM tariff. Do not ask for personal data.' },
            { role: 'user', content: `Location: ${input.state}. Connection: ${input.category}. Consumption: ${units} kWh. App estimate: INR ${total}. Suggest practical ways to reduce consumption.` }
          ], max_tokens: 300
        });
        return Response.json({ advice: result.response || 'Unable to generate advice right now.' }, { headers: { 'Cache-Control': 'no-store' } });
      } catch (error) { return Response.json({ error: 'AI generation failed. Please try again later.' }, { status: 502 }); }
    }
    return env.ASSETS.fetch(request);
  }
};

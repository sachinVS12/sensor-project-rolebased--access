// Reads a server-sent-events response (fetch + body stream). Used instead of EventSource so that an error answer
// (for example "ChirpStack is not connected") can be read, and the stream can be stopped with an AbortSignal.
// onEvent(eventName, parsedJsonData) is called for every event that has data.
export async function readEventStream(response, onEvent) {
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buf = '';
    for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += decoder.decode(value, { stream: true });
        let i;
        while ((i = buf.indexOf('\n\n')) >= 0) {
            const block = buf.slice(0, i);
            buf = buf.slice(i + 2);
            let event = 'message';
            const data = [];
            for (const line of block.split('\n')) {
                if (line.startsWith('event:')) event = line.slice(6).trim();
                else if (line.startsWith('data:')) data.push(line.slice(5).trimStart());
            }
            if (!data.length) continue;   // a ": ping" comment
            try {
                onEvent(event, JSON.parse(data.join('\n')));
            } catch {
                /* ignore an event that is not valid JSON */
            }
        }
    }
}

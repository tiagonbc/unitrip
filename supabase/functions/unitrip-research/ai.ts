// Pesquisa do hotel com Claude (web search + web fetch).
// Só roda quando o segredo ANTHROPIC_API_KEY está configurado e GEMINI_API_KEY não está.
import Anthropic from "npm:@anthropic-ai/sdk@^1.15.0";
import type { AiContext, AiResult } from "./research.ts";
import { normalizeAiResult, RESEARCH_RULES, RESEARCH_SCHEMA, researchRequestText } from "./ai-shared.ts";

const SUBMIT_TOOL = {
  name: "submit_research",
  description:
    "Envia o perfil final do hotel pesquisado. Chame uma única vez, no fim da pesquisa, com tudo o que foi encontrado.",
  strict: true,
  input_schema: RESEARCH_SCHEMA,
};

const SYSTEM = `Você é o assistente de pesquisa do UniTrip, um app em que uma família vota em qual hotel reservar para as férias.
Sua tarefa: pesquisar o hotel do link recebido e enviar um perfil factual com a ferramenta submit_research.

Como pesquisar:
- Use web_fetch no link recebido e, se achar, no site oficial do hotel. Use web_search para notas e opiniões de hóspedes (Booking, TripAdvisor, Google, Decolar) e para confirmar endereço e categoria. Poucas buscas bem escolhidas bastam.
- Se o link for de um grupo com vários hotéis, escolha a unidade que combina com o destino da viagem e diga qual no resumo.

${RESEARCH_RULES}`;

export async function aiResearch(apiKey: string, model: string, ctx: AiContext): Promise<{ result: AiResult; model: string } | null> {
  const client = new Anthropic({ apiKey, timeout: 110_000, maxRetries: 1 });

  const userText = researchRequestText(ctx);

  const messages: Anthropic.Beta.BetaMessageParam[] = [{ role: "user", content: userText }];
  const tools = [
    { type: "web_search_20260209", name: "web_search", max_uses: 4 },
    { type: "web_fetch_20260209", name: "web_fetch", max_uses: 4, max_content_tokens: 40000 },
    SUBMIT_TOOL,
  ] as unknown as Anthropic.Beta.BetaToolUnion[];

  for (let turn = 0; turn < 4; turn++) {
    const stream = client.beta.messages.stream({
      model,
      max_tokens: 16000,
      system: SYSTEM,
      messages,
      tools,
      tool_choice: { type: "auto" },
      thinking: { type: "adaptive" },
      output_config: { effort: "medium" },
      // Se o modelo recusar por engano, o servidor tenta de novo com um modelo de reserva.
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
    } as unknown as Anthropic.Beta.MessageCreateParamsStreaming);
    const msg = await stream.finalMessage();

    const submit = msg.content.find(
      (b): b is Anthropic.Beta.BetaToolUseBlock => b.type === "tool_use" && b.name === "submit_research",
    );
    if (submit) return { result: normalizeAiResult(submit.input), model: msg.model };

    if (msg.stop_reason === "refusal") return null;
    if (msg.stop_reason === "pause_turn") {
      // O servidor pausou o loop das ferramentas de busca: reenvia para continuar de onde parou.
      messages.push({ role: "assistant", content: msg.content });
      continue;
    }
    if (msg.stop_reason === "tool_use") {
      // Chamou alguma ferramenta nossa que não existe: responde com erro e segue.
      messages.push({ role: "assistant", content: msg.content });
      messages.push({
        role: "user",
        content: msg.content
          .filter((b): b is Anthropic.Beta.BetaToolUseBlock => b.type === "tool_use")
          .map((b) => ({ type: "tool_result" as const, tool_use_id: b.id, content: "Ferramenta indisponível.", is_error: true })),
      });
      continue;
    }
    // Terminou sem enviar: pede o envio.
    messages.push({ role: "assistant", content: msg.content });
    messages.push({ role: "user", content: "Agora envie o resultado final usando a ferramenta submit_research." });
  }
  return null;
}

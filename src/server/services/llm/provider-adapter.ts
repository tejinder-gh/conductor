// src/server/services/llm/provider-adapter.ts
import { LlmProvider } from "@prisma/client";

export interface LLMCallParams {
  provider: LlmProvider;
  model: string;
  apiKey: string;
  systemPrompt: string;
  userPrompt: string;
  temperature: number;
  maxTokens: number;
  customBaseUrl?: string;
}

export interface LLMResponse {
  content: string;
  tokenCount: { prompt: number; completion: number; total: number };
  latencyMs: number;
}

const PROVIDER_CONFIG: Record<LlmProvider, { baseUrl: string; requiresCustomUrl: boolean }> = {
  OPENAI: { baseUrl: "https://api.openai.com/v1", requiresCustomUrl: false },
  ANTHROPIC: { baseUrl: "https://api.anthropic.com/v1", requiresCustomUrl: false },
  GLM: { baseUrl: "https://open.bigmodel.cn/api/paas/v4", requiresCustomUrl: false },
  QWEN: { baseUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1", requiresCustomUrl: false },
  OLLAMA: { baseUrl: "http://localhost:11434/v1", requiresCustomUrl: true },
  CUSTOM: { baseUrl: "", requiresCustomUrl: true },
};

async function callOpenAICompatible(params: LLMCallParams): Promise<LLMResponse> {
  const config = PROVIDER_CONFIG[params.provider];
  const baseUrl = params.customBaseUrl || config.baseUrl;

  const startTime = Date.now();

  const response = await fetch(`${baseUrl}/chat/completions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${params.apiKey}`,
    },
    body: JSON.stringify({
      model: params.model,
      messages: [
        { role: "system", content: params.systemPrompt },
        { role: "user", content: params.userPrompt },
      ],
      temperature: params.temperature,
      max_tokens: params.maxTokens,
      stream: false,
    }),
  });

  const latencyMs = Date.now() - startTime;

  if (!response.ok) {
    const error = await response.text();
    throw new Error(`LLM API error (${response.status}): ${error}`);
  }

  const data = await response.json();

  return {
    content: data.choices[0]?.message?.content || "",
    tokenCount: {
      prompt: data.usage?.prompt_tokens || 0,
      completion: data.usage?.completion_tokens || 0,
      total: data.usage?.total_tokens || 0,
    },
    latencyMs,
  };
}

async function callAnthropic(params: LLMCallParams): Promise<LLMResponse> {
  const startTime = Date.now();

  const response = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": params.apiKey,
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify({
      model: params.model,
      system: params.systemPrompt,
      messages: [{ role: "user", content: params.userPrompt }],
      temperature: params.temperature,
      max_tokens: params.maxTokens,
    }),
  });

  const latencyMs = Date.now() - startTime;

  if (!response.ok) {
    const error = await response.text();
    throw new Error(`Anthropic API error (${response.status}): ${error}`);
  }

  const data = await response.json();

  return {
    content: data.content[0]?.text || "",
    tokenCount: {
      prompt: data.usage?.input_tokens || 0,
      completion: data.usage?.output_tokens || 0,
      total: (data.usage?.input_tokens || 0) + (data.usage?.output_tokens || 0),
    },
    latencyMs,
  };
}

export async function callLLM(params: LLMCallParams): Promise<LLMResponse> {
  if (params.provider === "ANTHROPIC") {
    return callAnthropic(params);
  }
  return callOpenAICompatible(params);
}
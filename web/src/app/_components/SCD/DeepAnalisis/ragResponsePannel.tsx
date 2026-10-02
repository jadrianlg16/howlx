"use client";

import { useState, useEffect } from "react";
import {
  Copy,
  ChevronDown,
  ChevronUp,
  MessageSquare,
  Clock,
  CheckCircle,
  Sparkles,
  AlertCircle,
  Brain,
} from "lucide-react";
import { Markdown } from "@/app/_components/markdown";
import { LoadingAnimation } from "@/app/_components/loadingAnimation";

interface Source {
  call_id: string;
  text?: string;
  formatted_text?: string;
  score: number;
  raw_segments?: Array<{
    speaker: string;
    text: string;
    start?: number;
    end?: number;
  }>;
  start_segment?: number;
  end_segment?: number;
}

interface ResponseData {
  answer: string;
  sources: Source[];
}

interface RagResponsePanelProps {
  responseData: ResponseData | null;
  isLoading: boolean;
  error: string | null;
}

const RagResponsePanel = ({
  responseData,
  isLoading,
  error,
}: RagResponsePanelProps) => {
  const [expandedSources, setExpandedSources] = useState<Set<number>>(
    new Set([0]),
  );

  /*
    Open what the answer cited. It always opened source 1, which is the
    highest-scoring chunk and not necessarily one the model used — so an answer
    resting entirely on "[Excerpt 2]" showed a collapsed card there and an
    expanded, irrelevant one above it.
  */
  useEffect(() => {
    if (!responseData?.answer) return;
    const cited = new Set(
      [...responseData.answer.matchAll(/Excerpt\s+(\d+)/gi)]
        .map((match) => Number(match[1]) - 1)
        .filter(
          (index) => index >= 0 && index < (responseData.sources?.length ?? 0),
        ),
    );
    setExpandedSources(cited.size > 0 ? cited : new Set([0]));
  }, [responseData]);
  const [copiedStates, setCopiedStates] = useState<Set<string>>(new Set());

  /*
    Was a hand-rolled splitter that understood `**bold**` and nothing else, so
    the headings, lists and tables the model actually emits arrived as literal
    asterisks and hyphens. One renderer now, shared with the chat panel.
  */
  const formatMarkdownText = (text: string) =>
    text ? <Markdown>{text}</Markdown> : null;

  const toggleSource = (index: number) => {
    const newExpanded = new Set(expandedSources);
    if (newExpanded.has(index)) {
      newExpanded.delete(index);
    } else {
      newExpanded.add(index);
    }
    setExpandedSources(newExpanded);
  };

  const copyToClipboard = async (text: string, id: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedStates(new Set([...copiedStates, id]));
      setTimeout(() => {
        setCopiedStates((prev) => {
          const newSet = new Set(prev);
          newSet.delete(id);
          return newSet;
        });
      }, 2000);
    } catch (err) {
      console.error("Failed to copy text: ", err);
    }
  };

  const getSourceText = (source: Source): string => {
    if (source.formatted_text) return source.formatted_text;
    if (source.text) return source.text;
    if (source.raw_segments?.length) {
      return source.raw_segments
        .map((segment) => `**${segment.speaker}:** ${segment.text}`)
        .join("\n");
    }
    return "No text available";
  };

  const getRelevanceColor = (score: number) => {
    if (score >= 0.8)
      return "bg-emerald-50 text-emerald-700 border-emerald-200";
    if (score >= 0.6) return "bg-blue-50 text-blue-700 border-blue-200";
    if (score >= 0.4) return "bg-amber-50 text-amber-700 border-amber-200";
    return "bg-red-50 text-red-700 border-red-200";
  };

  const renderEmptyState = () => (
    <div className="flex h-full flex-col items-center justify-center p-8 text-center">
      <div className="mb-6 flex h-20 w-20 items-center justify-center rounded-3xl bg-gradient-to-br from-purple-100 to-purple-200">
        <Brain className="h-10 w-10 text-[#B351FF]" />
      </div>
      <h3 className="mb-3 text-xl font-semibold text-gray-900">
        Ready for Analysis
      </h3>
      <p className="max-w-sm leading-relaxed text-gray-500">
        Submit a question and select any calls to get cited answers from your
        call recordings.
      </p>
      <div className="mt-6 flex items-center gap-2 text-sm text-[#B351FF]">
        <Sparkles className="h-4 w-4" />
        <span>AI Powered by Retrival Augmented Generation</span>
      </div>
    </div>
  );

  const renderLoading = () => (
    <div className="flex flex-col items-center justify-center p-12">
      <div className="mb-6">
        <LoadingAnimation alt="Analizando las transcripciones" />
      </div>
      <div className="text-center">
        <h3 className="mb-3 text-xl font-semibold text-gray-900">
          Analyzing Transcripts
        </h3>
        <p className="mb-4 text-gray-500">
          Our AI is processing your call data...
        </p>
        <div className="flex items-center justify-center gap-2 text-sm text-[#B351FF]">
          <Sparkles className="h-4 w-4 animate-pulse" />
          <span>This may take a few moments</span>
        </div>
      </div>
    </div>
  );

  const renderError = () => (
    <div className="p-6">
      <div className="rounded-2xl border-2 border-red-200 bg-red-50 p-6">
        <div className="flex items-start">
          <div className="flex-shrink-0">
            <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-red-100">
              <AlertCircle className="h-6 w-6 text-red-600" />
            </div>
          </div>
          <div className="ml-4">
            <h3 className="mb-2 text-lg font-semibold text-red-900">
              Analysis Failed
            </h3>
            <p className="mb-4 text-red-700">{error}</p>
            <p className="text-sm text-red-600">
              Please check your call IDs and try again.
            </p>
          </div>
        </div>
      </div>
    </div>
  );

  const renderResponse = () => {
    if (!responseData) return null;

    return (
      <div className="space-y-6 p-6">
        {/* Answer Section */}
        <div className="rounded-2xl border-2 border-[#B351FF]/20 bg-gradient-to-br from-[#B351FF]/5 to-purple-100/30 p-6">
          <div className="mb-4 flex items-center justify-between">
            <h3 className="flex items-center gap-2 text-xl font-semibold text-[#B351FF]">
              <Sparkles className="h-5 w-5" />
              RAG Result
            </h3>
            <button
              onClick={() => copyToClipboard(responseData.answer, "answer")}
              className="flex items-center space-x-2 rounded-lg px-3 py-2 text-sm text-[#B351FF] transition-all duration-200 hover:bg-purple-50 hover:text-[#9d44e8]"
            >
              {copiedStates.has("answer") ? (
                <CheckCircle className="h-4 w-4" />
              ) : (
                <Copy className="h-4 w-4" />
              )}
              <span>{copiedStates.has("answer") ? "Copied!" : "Copy"}</span>
            </button>
          </div>
          <div className="leading-relaxed text-gray-800">
            {formatMarkdownText(responseData.answer)}
          </div>
        </div>

        {/* Sources Section */}
        {responseData.sources && responseData.sources.length > 0 && (
          <div>
            <h3 className="mb-4 flex items-center gap-2 text-xl font-semibold text-gray-900">
              <MessageSquare className="h-5 w-5 text-[#B351FF]" />
              Source Evidence ({responseData.sources.length})
            </h3>

            <div className="space-y-4">
              {responseData.sources.map((source, index) => {
                const sourceText = getSourceText(source);
                const isExpanded = expandedSources.has(index);

                return (
                  <div
                    key={index}
                    className="overflow-hidden rounded-2xl border-2 border-gray-200 bg-white shadow-sm transition-all duration-200 hover:shadow-md"
                  >
                    {/* Source Header */}
                    <div
                      className="cursor-pointer border-b border-gray-200 bg-gradient-to-r from-gray-50 to-purple-50/30 p-4 transition-all duration-200 hover:from-purple-50/50 hover:to-purple-100/50"
                      onClick={() => toggleSource(index)}
                    >
                      <div className="flex items-center justify-between">
                        <div className="flex items-center space-x-3">
                          <div className="flex items-center space-x-3">
                            {/*
                              The number the ANSWER cites. It always matched
                              this position, but nothing said so: the answer
                              reads "[Excerpt 2]" and the card showed a bare
                              purple 2, leaving the reader to infer they were
                              the same thing. A citation you cannot follow is
                              half a citation.
                            */}
                            <div
                              title={`Excerpt ${index + 1}`}
                              className="flex h-10 min-w-[3.25rem] flex-col items-center justify-center rounded-xl bg-gradient-to-br from-[#B351FF] to-[#9d44e8] px-2 leading-none text-white shadow-lg"
                            >
                              <span className="text-[9px] uppercase tracking-wide opacity-80">
                                Excerpt
                              </span>
                              <span className="text-sm font-bold">
                                {index + 1}
                              </span>
                            </div>
                            <div>
                              <h4 className="text-lg font-semibold text-gray-900">
                                Call {source.call_id}
                              </h4>
                              {source.start_segment !== undefined &&
                                source.end_segment !== undefined && (
                                  <p className="text-sm text-gray-500">
                                    Segments {source.start_segment + 1}-
                                    {source.end_segment + 1}
                                  </p>
                                )}
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center space-x-3">
                          <span
                            className={`rounded-full border px-3 py-1.5 text-xs font-semibold ${getRelevanceColor(source.score)}`}
                          >
                            {(source.score * 100).toFixed(1)}% relevance
                          </span>
                          {isExpanded ? (
                            <ChevronUp className="h-5 w-5 text-gray-400" />
                          ) : (
                            <ChevronDown className="h-5 w-5 text-gray-400" />
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Source Content */}
                    {isExpanded && (
                      <div className="p-6">
                        <div className="mb-4 flex items-center justify-between">
                          <span className="text-sm font-semibold text-gray-700">
                            Transcript Excerpt
                          </span>
                          <button
                            onClick={() =>
                              copyToClipboard(sourceText, `source-${index}`)
                            }
                            className="flex items-center space-x-2 rounded-lg px-3 py-1.5 text-xs text-gray-600 transition-all duration-200 hover:bg-purple-50 hover:text-[#B351FF]"
                          >
                            {copiedStates.has(`source-${index}`) ? (
                              <CheckCircle className="h-3 w-3" />
                            ) : (
                              <Copy className="h-3 w-3" />
                            )}
                            <span>
                              {copiedStates.has(`source-${index}`)
                                ? "Copied!"
                                : "Copy"}
                            </span>
                          </button>
                        </div>

                        <div className="rounded-xl border-l-4 border-[#B351FF] bg-gradient-to-r from-purple-50 to-purple-100/50 p-4 text-sm leading-relaxed text-gray-700">
                          {formatMarkdownText(sourceText)}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="flex flex-1 flex-col overflow-hidden rounded-2xl border border-gray-200/50 bg-white/80 shadow-xl backdrop-blur-sm">
      {/* Header */}
      <div className="bg-gradient-to-r from-[#B351FF] to-[#9d44e8] px-6 py-5 text-white">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <Brain className="h-6 w-6" />
            <div>
              <h2 className="text-xl font-semibold">Cited Results</h2>
              <p className="text-sm text-purple-100">RAG-powered AI Analysis</p>
            </div>
          </div>
          {responseData && (
            <div className="flex items-center space-x-2 text-sm text-purple-100">
              <Clock className="h-4 w-4" />
              <span>Just now</span>
            </div>
          )}
        </div>
      </div>

      {/* Content */}
      <div className="flex-1 overflow-y-auto">
        {isLoading
          ? renderLoading()
          : error
            ? renderError()
            : responseData
              ? renderResponse()
              : renderEmptyState()}
      </div>
    </div>
  );
};

export default RagResponsePanel;

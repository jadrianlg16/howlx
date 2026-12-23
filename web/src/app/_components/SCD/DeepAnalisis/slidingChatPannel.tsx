"use client";

import { useState, useEffect } from "react";
import {
  Plus,
  Zap,
  MessageCircle,
  Hash,
  Send,
  Search,
  Calendar,
  Building,
  User,
} from "lucide-react";
import { formatCallDate } from "@/app/utils/dates";

// Define a type for the call options received from the parent
interface CallOption {
  id: string;
  name: string;
  callDate: string;
  client: string;
  clientCompany: string;
  category: string;
  rating: string;
}

interface SlidingChatPanelProps {
  question: string;
  callIds: string[]; // These are the IDs of calls already selected for analysis
  onQuestionChange: (question: string) => void;
  onAddCallId: (callId: string) => void;
  onRemoveCallId: (callId: string) => void;
  onSubmitQuestion: () => void; // This will trigger the API call in the parent
  availableCalls: CallOption[]; // Latest 5 calls by default
  onSearchCalls: (searchTerm: string) => CallOption[];
}

const SlidingChatPanel = ({
  question = "",
  callIds = [],
  onQuestionChange,
  onAddCallId,
  onRemoveCallId,
  onSubmitQuestion,
  availableCalls = [],
  onSearchCalls,
}: SlidingChatPanelProps) => {
  const [searchTerm, setSearchTerm] = useState("");
  const [searchResults, setSearchResults] = useState<CallOption[]>([]);
  const [isSearching, setIsSearching] = useState(false);

  // Debounced search
  useEffect(() => {
    const timeoutId = setTimeout(() => {
      if (searchTerm.trim()) {
        setIsSearching(true);
        const results = onSearchCalls(searchTerm);
        setSearchResults(results);
        setIsSearching(false);
      } else {
        setSearchResults([]);
        setIsSearching(false);
      }
    }, 300);

    return () => clearTimeout(timeoutId);
  }, [searchTerm, onSearchCalls]);

  const handleQuestionSelect = (sampleQuestion: string) => {
    onQuestionChange(sampleQuestion);
  };

  const handleClearSearch = () => {
    setSearchTerm("");
    setSearchResults([]);
  };

  const predefinedQuestions = [
    {
      text: "What was the issue in this call?",
      label: "Issue Identification",
      icon: "🔍",
    },
    {
      text: "Was the issue resolved?",
      label: "Resolution Status",
      icon: "✅",
    },
    {
      text: "What was the takeaway from this call?",
      label: "Key Insights",
      icon: "💡",
    },
  ];

  // Get the calls to display (search results or default latest 5)
  const callsToDisplay = searchTerm.trim() ? searchResults : availableCalls;

  return (
    <div className="flex flex-1 flex-col overflow-hidden rounded-2xl border border-gray-200/50 bg-white/80 shadow-xl backdrop-blur-sm lg:max-w-md">
      {/* Header */}
      <div className="bg-gradient-to-r from-[#B351FF] to-[#9d44e8] px-6 py-5 text-white">
        <div className="flex items-center gap-3">
          <MessageCircle className="h-6 w-6" />
          <div>
            <h2 className="text-xl font-semibold">Q&A Chat</h2>
            <p className="text-sm text-purple-100">
              Ask questions about your recordings and receive precise cited
              answers
            </p>
          </div>
        </div>
      </div>

      <div className="flex-1 space-y-6 overflow-y-auto p-6">
        {/* Question Input */}
        <div className="space-y-3">
          <label
            htmlFor="question"
            className="block text-sm font-semibold text-gray-900"
          >
            Your Question
          </label>
          <div className="relative">
            <textarea
              id="question"
              value={question}
              onChange={(e) => onQuestionChange(e.target.value)}
              placeholder="What would you like to know about the call?"
              className="w-full resize-none rounded-xl border-2 border-gray-200 bg-gray-50/50 p-4 transition-all focus:border-[#B351FF] focus:outline-none focus:ring-2 focus:ring-[#B351FF]/20"
              rows={4}
            />
            <div className="absolute bottom-3 right-3 rounded-md bg-white px-2 py-1 text-xs text-gray-400">
              {question?.length || 0} chars
            </div>
          </div>
        </div>

        {/* Predefined Questions */}
        <div className="space-y-3">
          <h3 className="flex items-center gap-2 text-sm font-semibold text-gray-900">
            <Zap className="h-4 w-4 text-[#B351FF]" />
            Quick Questions
          </h3>
          <div className="grid gap-3">
            {predefinedQuestions.map((q, index) => (
              <button
                key={index}
                onClick={() => handleQuestionSelect(q.text)}
                className="group rounded-xl border border-gray-200 bg-gradient-to-r from-gray-50 to-purple-50/50 p-4 text-left transition-all duration-200 hover:border-[#B351FF]/30 hover:from-purple-50 hover:to-purple-100 hover:shadow-md"
              >
                <div className="flex items-start gap-3">
                  <span className="text-lg">{q.icon}</span>
                  <div>
                    <div className="mb-1 font-medium text-gray-900 transition-colors group-hover:text-[#B351FF]">
                      {q.label}
                    </div>
                    <div className="text-sm text-gray-600">{q.text}</div>
                  </div>
                </div>
              </button>
            ))}
          </div>
        </div>

        {/* Call Search Section */}
        <div className="space-y-4">
          <h3 className="flex items-center gap-2 text-sm font-semibold text-gray-900">
            <Hash className="h-4 w-4 text-[#B351FF]" />
            Search & Select Calls
          </h3>

          {/* Search Input */}
          <div className="relative">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 transform text-gray-400" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Search by client, company, title, category..."
              className="w-full rounded-xl border-2 border-gray-200 bg-gray-50/50 p-3 pl-10 pr-10 transition-all focus:border-[#B351FF] focus:outline-none focus:ring-2 focus:ring-[#B351FF]/20"
            />
            {searchTerm && (
              <button
                onClick={handleClearSearch}
                className="absolute right-3 top-1/2 -translate-y-1/2 transform text-gray-400 transition-colors hover:text-gray-600"
              >
                <svg
                  width="16"
                  height="16"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <line x1="18" y1="6" x2="6" y2="18"></line>
                  <line x1="6" y1="6" x2="18" y2="18"></line>
                </svg>
              </button>
            )}
          </div>

          {/* Search Status */}
          {searchTerm && (
            <div className="text-sm text-gray-600">
              {isSearching ? (
                <span className="flex items-center gap-2">
                  <div className="h-4 w-4 animate-spin rounded-full border-2 border-[#B351FF] border-t-transparent"></div>
                  Searching...
                </span>
              ) : (
                <span>
                  {searchResults.length === 0
                    ? "No calls found matching your search"
                    : `Found ${searchResults.length} call${searchResults.length !== 1 ? "s" : ""}`}
                </span>
              )}
            </div>
          )}

          {/* Available Calls Display */}
          {callsToDisplay.length > 0 && (
            <div className="space-y-2">
              <h4 className="flex items-center gap-2 text-sm font-semibold text-gray-700">
                {searchTerm ? (
                  <>
                    <Search className="h-4 w-4" />
                    Search Results:
                  </>
                ) : (
                  <>
                    <Calendar className="h-4 w-4" />
                    Últimas llamadas:
                  </>
                )}
              </h4>
              <div className="max-h-60 space-y-2 overflow-y-auto rounded-xl border border-gray-200 bg-gray-50 p-3">
                {callsToDisplay
                  .filter((call) => !callIds.includes(call.id)) // Only show calls not yet added
                  .map((call) => (
                    <div
                      key={call.id}
                      className="group rounded-lg border border-gray-100 bg-white p-3 transition-all duration-200 hover:shadow-md"
                    >
                      <div className="flex items-start justify-between">
                        <div className="min-w-0 flex-1">
                          <div className="mb-1 truncate text-sm font-medium text-gray-800">
                            {call.name}
                          </div>
                          <div className="mb-2 flex items-center gap-3 text-xs text-gray-500">
                            <span className="flex items-center gap-1">
                              <User className="h-3 w-3" />
                              {call.client}
                            </span>
                            <span className="flex items-center gap-1">
                              <Building className="h-3 w-3" />
                              {call.clientCompany}
                            </span>
                          </div>
                          <div className="flex items-center gap-2 text-xs">
                            <span className="text-gray-400">
                              {formatCallDate(call.callDate)}
                            </span>
                            <span className="text-gray-400">•</span>
                            <span className="text-gray-600">
                              {call.category}
                            </span>
                            <span className="text-gray-400">•</span>
                            <span
                              className={`rounded-full px-2 py-1 text-xs font-semibold ${
                                call.rating === "Positive"
                                  ? "bg-green-100 text-green-800"
                                  : call.rating === "Mid"
                                    ? "bg-blue-100 text-blue-800"
                                    : call.rating === "Mid2"
                                      ? "bg-yellow-100 text-yellow-800"
                                      : "bg-red-100 text-red-800"
                              }`}
                            >
                              {call.rating}
                            </span>
                          </div>
                        </div>
                        <button
                          onClick={() => onAddCallId(call.id)}
                          className="ml-3 rounded-lg bg-[#B351FF]/10 px-3 py-2 text-xs font-medium text-[#B351FF] transition-all duration-200 hover:bg-[#B351FF]/20 group-hover:bg-[#B351FF] group-hover:text-white"
                        >
                          <Plus className="mr-1 inline h-3 w-3" />
                          Agregar
                        </button>
                      </div>
                    </div>
                  ))}
                {callsToDisplay.filter((call) => !callIds.includes(call.id))
                  .length === 0 && (
                  <p className="py-4 text-center text-sm text-gray-500">
                    {searchTerm
                      ? "All search results have been added."
                      : "All available calls have been added."}
                  </p>
                )}
              </div>
            </div>
          )}

          {/* Selected Call IDs List */}
          {callIds && callIds.length > 0 && (
            <div className="space-y-2">
              <h4 className="text-sm font-semibold text-gray-700">
                Selected Calls:
              </h4>
              <div className="max-h-40 space-y-2 overflow-y-auto">
                {callIds.map((callId) => {
                  // Find the call details from either search results or available calls
                  const selectedCall = [
                    ...availableCalls,
                    ...searchResults,
                  ].find((call) => call.id === callId);
                  const displayName = selectedCall
                    ? selectedCall.name
                    : `Call ${callId}`;

                  return (
                    <div
                      key={callId}
                      className="group flex items-center justify-between rounded-xl border border-purple-200/50 bg-gradient-to-r from-purple-50 to-purple-100/50 p-3"
                    >
                      <div className="min-w-0 flex-1">
                        <span className="flex items-center gap-2 font-medium text-gray-900">
                          <div className="h-2 w-2 flex-shrink-0 rounded-full bg-[#B351FF]"></div>
                          <span className="truncate">{displayName}</span>
                        </span>
                        {selectedCall && (
                          <div className="ml-4 mt-1 text-xs text-gray-500">
                            {selectedCall.client} • {selectedCall.clientCompany}
                          </div>
                        )}
                      </div>
                      <button
                        onClick={() => onRemoveCallId(callId)}
                        className="ml-2 flex-shrink-0 rounded-lg p-1 text-gray-400 transition-all duration-200 hover:bg-red-50 hover:text-red-500"
                      >
                        <svg
                          width="16"
                          height="16"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        >
                          <line x1="18" y1="6" x2="6" y2="18"></line>
                          <line x1="6" y1="6" x2="18" y2="18"></line>
                        </svg>
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Submit Button */}
        <button
          onClick={onSubmitQuestion}
          disabled={!question?.trim() || !callIds?.length}
          className="flex w-full items-center justify-center gap-3 rounded-xl bg-gradient-to-r from-[#B351FF] to-[#9d44e8] px-6 py-4 font-semibold text-white transition-all duration-200 hover:scale-[1.02] hover:from-[#9d44e8] hover:to-[#8b3dd9] hover:shadow-lg disabled:scale-100 disabled:cursor-not-allowed disabled:from-gray-300 disabled:to-gray-300 disabled:shadow-none"
        >
          <Send className="h-5 w-5" />
          {!question?.trim() || !callIds?.length
            ? "Enter question & select call IDs to analyze"
            : "Analyze Calls with AI"}
        </button>
      </div>
    </div>
  );
};

export default SlidingChatPanel;

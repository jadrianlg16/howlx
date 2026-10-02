import { Markdown } from "@/app/_components/markdown";

interface Props {
  role: "user" | "assistant";
  text: string;
}

export const ChatMessage: React.FC<Props> = ({ role, text }) => {
  const isUser = role === "user";

  return (
    <div className={`flex ${isUser ? "justify-end" : "justify-start"} mb-2`}>
      <div
        className={`max-w-[85%] rounded-lg px-4 py-2 text-sm ${
          isUser
            ? "rounded-br-none bg-purple-500 text-white"
            : "rounded-bl-none bg-gray-100 text-gray-800"
        }`}
      >
        {/*
          Only the assistant's side is parsed. A user who types `**` means the
          asterisks, and rendering their own message as Markdown would silently
          rewrite what they said back at them.

          max-w-xs (320px) was also cutting every reply into a narrow ribbon
          inside a panel that can be 400px wide.
        */}
        {isUser ? text : <Markdown>{text}</Markdown>}
      </div>
    </div>
  );
};

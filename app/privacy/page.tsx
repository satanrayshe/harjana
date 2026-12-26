import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = { title: "Privacy and terms · Harjana" };

export default function Privacy() {
  return (
    <div className="min-h-dvh p-2 sm:p-4 lg:p-6">
      <main className="paper mx-auto max-w-[760px] rounded-[14px] px-5 py-8 text-[15px] leading-relaxed sm:px-10">
        <p className="font-serif text-[28px] leading-none font-semibold">
          <Link href="/">Harjana</Link>
        </p>
        <h1 className="mt-8 font-serif text-2xl font-semibold">Privacy</h1>
        <ul className="mt-3 list-disc space-y-2 pl-5">
          <li>Before anything leaves your browser, account and card numbers, UPI IDs, phone numbers, email addresses, reference numbers and people&rsquo;s names found after words like &ldquo;to&rdquo;, &ldquo;from&rdquo; or &ldquo;Dear&rdquo; are replaced with placeholders such as ACCT_1. The list of what each placeholder stands for stays in the page and is gone when you close it.</li>
          <li>Name detection is pattern based and can miss a name written in an unusual place. Open &ldquo;See exactly what will be sent&rdquo; before you run it and edit your text if something is still visible.</li>
          <li>The server checks every request and refuses text that still contains a phone number, UPI ID, masked account number or long digit string.</li>
          <li>The redacted text is sent to Google&rsquo;s Gemini API to run the agent. Google&rsquo;s terms for the free tier of that API apply to it.</li>
          <li>The server has no database and writes no message text to logs. It keeps a short-lived, in-memory count of requests per connection to limit abuse.</li>
          <li>Your name and the letters are filled in on your device and are never sent.</li>
        </ul>
        <h1 className="mt-8 font-serif text-2xl font-semibold">Terms</h1>
        <ul className="mt-3 list-disc space-y-2 pl-5">
          <li>Harjana is a free tool that prepares a draft. It is not legal advice and it is not connected to the Reserve Bank of India or any bank.</li>
          <li>Read the letter and check the dates against your own records before you send it. You are the one making the claim.</li>
          <li>The rule covers failed transactions where the bank or payment system is at fault. Fraud, disputes with a seller and international payments are outside it, and the tool says so when it sees them.</li>
          <li>The service runs on a free model quota and may be unavailable at times.</li>
        </ul>
      </main>
    </div>
  );
}

import { describe, expect, test } from "vitest";
import { redact, restore, findLeaks } from "@/lib/privacy/redact";

describe("redact", () => {
  test("a VPA becomes a token and the same VPA gets the same token", () => {
    const { text, map } = redact("Paid to ramesh.k@okhdfcbank. Refund from ramesh.k@okhdfcbank and sita99@ybl");
    expect(text).toBe("Paid to [VPA_1]. Refund from [VPA_1] and [VPA_2]");
    expect(map["[VPA_1]"]).toBe("ramesh.k@okhdfcbank");
  });
  test("an email is not mistaken for a VPA", () => {
    expect(redact("write to care.desk@bankmail.co.in today").text).toBe("write to [EMAIL_1] today");
  });
  test("masked and full account numbers are removed", () => {
    const { text } = redact("A/c XX1234 debited. Acct no. 50100234567891 credited. Card x5555 used. a/c **9087");
    expect(text).not.toMatch(/1234|50100234567891|5555|9087/);
    expect(text).toContain("[ACCT_");
  });
  test("a 16-digit card number written in groups is removed", () => {
    expect(redact("card 4567 8901 2345 6789 charged").text).toBe("card [ACCT_1] charged");
  });
  test("mobile numbers are removed, with or without +91", () => {
    const { text } = redact("Call 9876543210 or +91 98765-43210 or +919812345678");
    expect(text).not.toMatch(/\d{5}/);
    expect(text.match(/\[PHONE_\d\]/g)?.length).toBe(3);
  });
  test("a 12-digit UPI reference becomes a stable REF token so messages can still be matched", () => {
    const a = redact("UPI Ref no 434512345678 debited\nReversal for UPI Ref 434512345678");
    expect(a.text).toBe("UPI Ref no [REF_1] debited\nReversal for UPI Ref [REF_1]");
  });
  test("amounts and dates survive", () => {
    const s = "Rs.1,29,900.00 debited on 21-12-2026 at 05:20:26, INR 499 on 2026-08-21";
    expect(redact(s).text).toBe(s);
  });
  test("a person's name after 'to' or 'from' or 'Dear' is removed", () => {
    const { text } = redact("Dear Shreya Nair, Rs 500 sent to RAMESH KUMAR on 01-12-26. Rs 90 from Anil Mehta.");
    expect(text).not.toMatch(/Shreya|Nair|RAMESH|KUMAR|Anil|Mehta/);
    expect(text).toContain("Rs 500 sent to [NAME_");
  });
  test("a business name is kept, because the agent needs it to tell a merchant from a person", () => {
    const { text } = redact("Rs 899 paid to SWIGGY. Rs 240 to Sri Balaji Medical Stores. Rs 60 to IRCTC");
    expect(text).toContain("SWIGGY");
    expect(text).toContain("Sri Balaji Medical Stores");
    expect(text).toContain("IRCTC");
  });
  test("Devanagari text passes through with numbers redacted", () => {
    const { text } = redact("आपके खाते XX4411 से Rs 750 कट गए, UPI Ref 512300991122");
    expect(text).toBe("आपके खाते [ACCT_1] से Rs 750 कट गए, UPI Ref [REF_1]");
  });
  test("restore puts every original value back", () => {
    const src = "Dear Anil Mehta, A/c XX1234 debited Rs 5 to sita99@ybl Ref 434512345678, call 9876543210";
    const { text, map } = redact(src);
    expect(restore(text, map)).toBe(src);
  });
});

describe("findLeaks (server-side refusal)", () => {
  test("redacted text has no leaks", () => {
    const { text } = redact("A/c XX1234 debited Rs 5,000.00 to sita99@ybl Ref 434512345678, call 9876543210 on 12-12-2026");
    expect(findLeaks(text)).toEqual([]);
  });
  test("raw text is reported by kind", () => {
    const kinds = findLeaks("pay sita99@ybl from 50100234567891 call 9876543210").map((l) => l.kind);
    expect(kinds).toEqual(expect.arrayContaining(["vpa", "long_number", "phone"]));
  });
  test("leak reports never echo the leaked value", () => {
    expect(JSON.stringify(findLeaks("sita99@ybl 9876543210"))).not.toMatch(/sita99|9876543210/);
  });
});

describe("redacting a follow-up answer with the run's existing token map", () => {
  test("a value seen before gets its old token and a new value gets the next number", () => {
    const first = redact("paid sita99@ybl from A/c XX1234");
    const second = redact("sita99@ybl is my sister, her other id is sita@okaxis", first.map);
    expect(second.text).toBe("[VPA_1] is my sister, her other id is [VPA_2]");
    expect(second.map["[VPA_1]"]).toBe("sita99@ybl");
    expect(second.map["[ACCT_1]"]).toBe("XX1234");
  });
});

describe("names in awkward places", () => {
  test("a name that ends a sentence is still removed", () => {
    const { text } = redact("Rs 1,200.00 debited by IMPS to Rohan Verma. Ref 635012340099. Beneficiary not credited.");
    expect(text).not.toMatch(/Rohan|Verma/);
    expect(text).toContain("to [NAME_1]. Ref [REF_1]");
  });
  test("a Hinglish alert that names the payee before 'ko' or before the UPI handle", () => {
    const { text } = redact("Aapke A/c XX4411 se Rs 350.00 kat gaye, UPI se Rohit Sharma (rohit.s91@ybl) ko. Rs 90 Sunita Devi ko bheje gaye.");
    expect(text).not.toMatch(/Rohit|Sharma|Sunita|Devi/);
  });
  test("an initial with a dot stays part of the name", () => {
    expect(redact("paid to R. Kumar on 01-12-26").text).toBe("paid to [NAME_1] on 01-12-26");
  });
  test("a business before a handle is kept", () => {
    expect(redact("UPI se Sharma Medical Stores (smed@okaxis) ko").text).toContain("Sharma Medical Stores");
  });
});

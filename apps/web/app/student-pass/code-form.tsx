"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { parseStudentPassPayload, studentPassClaimPath } from "@heart-and-hustle/shared";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export default function StudentCodeForm() {
  const router = useRouter();
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  return (
    <form
      className="space-y-3 rounded-xl border bg-white p-5"
      onSubmit={(e) => {
        e.preventDefault();
        const parsed = parseStudentPassPayload(code);
        if (!parsed) {
          setError("Enter the 9-character code from your organizer.");
          return;
        }
        setError(null);
        router.push(studentPassClaimPath(parsed));
      }}
    >
      <Label htmlFor="student-code">Free Student Pass code</Label>
      <Input id="student-code" className="font-mono uppercase" autoComplete="off" placeholder="ABC-DEF-GHJ"
        value={code} onChange={(e) => setCode(e.target.value)} />
      {error ? <p className="text-sm text-red-600" role="alert">{error}</p> : null}
      <Button type="submit" className="w-full bg-hh-primary text-white hover:bg-hh-primary/90">Continue</Button>
    </form>
  );
}

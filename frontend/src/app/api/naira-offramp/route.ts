// Server-side only — logs a simulated Naira payout request. See
// lib/naira-offramp.ts's header comment for the full honest status: this
// does not move real money. Called by the borrow flow after a real, on-chain
// USDC openLoan() succeeds — the currency choice is a purely post-disbursement
// concern, the contract itself never knows about it.
import { requestNairaPayout, type NairaPayoutRequest } from "@/lib/naira-offramp";
import { NextResponse } from "next/server";

export const runtime = "nodejs";

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as Partial<NairaPayoutRequest>;
    const { loanId, usdcAmount, chainId, borrowerAddress, bankAccountNumber, bankName, accountHolderName } = body;
    if (!loanId || !usdcAmount || !chainId || !borrowerAddress || !bankAccountNumber || !bankName || !accountHolderName) {
      return NextResponse.json({ error: "Missing required field(s)" }, { status: 400 });
    }
    const record = requestNairaPayout({ loanId, usdcAmount, chainId, borrowerAddress, bankAccountNumber, bankName, accountHolderName });
    return NextResponse.json(record);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

# 0005: The app never touches money

**Status:** accepted

**Context.** Housemates already pay the Manager by bank QR. Handling payments would add legal, security, and trust risk to a student project. Housemates also rejected money penalties.

**Decision.** HomeButler shows each person's amount and the Manager's existing QR image. The housemate pays in their own bank app, taps **Paid**, and the Manager taps **Accept**. No payment integration, no fines. The only payment-related data stored is the Manager's QR image.

**Alternatives rejected.**
- Payment gateway or bank API: cost, compliance, and risk for no benefit here.
- Automatic payment verification: not possible without bank access.

**Consequences.** No payment risk and nothing sensitive to leak. Payment status relies on honest taps and the Manager's check, which matches how the house already works.

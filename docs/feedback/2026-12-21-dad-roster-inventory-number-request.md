# Message to dad: roster inventory number and report follow-ups (2026-12-21)

Draft message from Ryan. Dad replies inline under each number.

---

Hi Dad,

Thanks for the answers on reporting a damaged tag. The app side is being built now. I have four small questions so the lost/stolen part works properly. Just reply under each number.

**1. Can you add `inventory_number` to each rider in the roster download?**
This is what lets a marshal search for a rider by name (for lost or stolen tags), see their club, and then report the right tag. It also lets the app show who the tag belongs to on the "are you sure?" screen, so a typo can't block the wrong rider's tag. No other change is needed, just one extra field per roster row, for example `"inventory_number": "TM-00000001"`.

Your answer:

**2. What does a real inventory number look like?**
We are assuming `TM-` followed by 8 digits, e.g. `TM-00000001`. Is that right, or can it be shorter, longer or contain letters? The app checks the format before sending, so I want it to match the real ones.

Your answer:

**3. (Optional, nice to have) Can the two 409 cases come back as different statuses?**
Right now 409 means either "tag already replaced" or "already reported with a different reason". The app can only show one combined message ("already replaced, or already reported with a different reason, contact the platform admin"). If they were separate (for example 409 and 410, or a `reason` in the body), the marshal would get a clearer message. If it is a hassle, the combined message is fine.

Your answer:

**4. After a tag is reported, what does a normal tag lookup (scanning the QR) show?**
For example: does it come back as not valid/revoked, and does it say why (damaged, lost, stolen)? I want the scan screen to show the right thing if someone scans the old tag later.

Your answer:

Thanks!
Ryan

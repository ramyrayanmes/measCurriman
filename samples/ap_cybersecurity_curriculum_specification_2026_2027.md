# CURRICULUM SPECIFICATION DOCUMENT

| Modern Education American School | **Department: Computer Science** |
| :--- | :--- |
| **Grade Level: High School (Grade 11–12)** | **Academic Year: 2026–2027** |
| **Prerequisites: Prior CS / Coding Coursework** | **Annual Instruction: ~120–180 Instructional Hours (Full Year)** |

---

## 1. Course Description
AP Cybersecurity is a full-year, college-level course designed for high school students who have prior experience with computer science or coding. The course prepares students to sit for the **College Board AP Cybersecurity examination** while developing practical, hands-on skills applicable to cybersecurity careers. Built on three pillars—conceptual understanding (*the why*), technical proficiency (*the how*), and ethical responsibility (*the should we*)—the course uses free and open-source tools inside isolated virtual environments and sandboxed platforms (**TryHackMe, PicoCTF**).

---

## 2. Course Objectives & Big Ideas Alignment
* **Big Idea 1 — Cybersecurity Concepts & Issues (Unit 1):** CIA Triad, threat actors, history, ethics, and NIST NICE careers.
* **Big Idea 2 — Network Security (Unit 2):** OSI/TCP-IP, protocols, Wireshark, Nmap scanning, firewalls (UFW), VPNs.
* **Big Idea 3 — Cryptography (Unit 3):** Symmetric/asymmetric encryption, hashing, PKI, certificates, TLS/SSL.
* **Big Idea 4 — System & Application Security (Unit 4):** OS hardening, OWASP Top 10 (DVWA), vulnerability scanning, secure coding.
* **Big Idea 5 — Threats, Vulnerabilities & Defenses (Unit 5):** Kill Chain, MITRE ATT&CK, malware sandboxing, Snort IDS, SIEM.
* **Big Idea 6 — Identity & Access Management (Unit 6):** Authentication factors, MFA, IAM, least privilege, password hashing/cracking.
* **Big Idea 7 — Incident Response & Forensics (Unit 7):** NIST IR lifecycle, chain of custody, Autopsy, Volatility, incident reporting.
* **Big Idea 8 — Risk, Governance & Compliance (Unit 8):** Risk matrices, NIST CSF, GDPR/HIPAA/PCI-DSS, security policies, BCP/DRP.

---

## 3. Learning Outcomes
Upon completion of this course, students will be able to:
* Analyze cybersecurity scenarios and network/forensic artifacts (`.pcap`, disk images, memory dumps).
* Configure basic host firewalls, encrypt/sign files with OpenSSL/GPG, and harden Linux/Windows VMs.
* Identify web vulnerabilities (SQLi, XSS, broken auth) defensively and propose secure coding fixes.
* Reconstruct an attack timeline and author a formal Incident Response report and Acceptable Use/Password Policy.
* Apply ethical reasoning and legal frameworks to real-world cybersecurity dilemmas.

---

## 4. Course Materials and Resources
* **Lab Environment:** Desktop Computer Lab (isolated VirtualBox VMs: Ubuntu, Windows, Metasploitable, DVWA).
* **Free Online Platforms:** **TryHackMe**, **PicoCTF**, **MITRE ATT&CK Navigator**, **Any.run**, **NIST CSF**, **Hack The Box** (enrichment).
* **Open-Source Tools:** Wireshark, Nmap, Autopsy, Volatility 3, OpenSSL, GPG, Snort, John the Ripper / Hashcat, Elastic Stack.
* **References:** NIST SP 800-61, NIST SP 800-53, Cisco *Cybersecurity Essentials*, College Board AP Cybersecurity CED.

---

## 5. Course Content

### Semester 1 (Sept 6 – Jan 21)
* **Unit 1: Foundations of Cybersecurity** (CIA Triad, threat actors, history, ethics, TryHackMe Pre-Security).
* **Unit 2: Networking & Communications Security** (OSI/TCP-IP, Wireshark, Nmap, UFW firewalls, DNS/ARP, VPNs).
* **Unit 3: Cryptography & Data Protection** (AES, RSA, hashing, digital signatures, PKI, TLS/HTTPS).
* **Unit 4: System & Application Security** (Linux/Windows hardening, OpenVAS/Nessus, DVWA OWASP Top 10, secure coding, SolarWinds).

### Semester 2 (Feb 7 – Jun 15 — AP Exam Ready by Apr 30)
* **Unit 5: Threats, Attacks & Defenses** (Kill Chain, phishing, Any.run malware, DoS/MITM, MITRE ATT&CK, Snort IDS, SIEM).
* **Unit 6: Identity, Access & Authentication** (MFA, Hashcat/John, least privilege IAM, OAuth/SSO, AD/LDAP).
* **Unit 7: Incident Response & Digital Forensics** (NIST IR lifecycle, `dd`, Autopsy, Volatility, network forensics, IR report).
* **Unit 8: Risk, Policy & Governance** (Risk matrix, NIST CSF, GDPR/HIPAA/PCI-DSS, security policies, BCP/DRP).
* **Unit 9: AP Exam Preparation (Late April)** — Comprehensive review, FRQ workshops, full timed Mock AP Exam.

---

## 6. Teaching Methods/Strategies
* **Learn-by-Doing Virtual Labs:** Every conceptual unit pairs with isolated hands-on labs.
* **CTFs & Tabletop Exercises:** PicoCTF/TryHackMe challenges and ransomware/breach tabletop simulations.
* **Case Studies & Debates:** Real breaches (Equifax, WannaCry, Target, SolarWinds) and zero-day ethics.

---

## 7. List of Projects & AP Deliverables
* **Semester 1 Projects (Due Dec 24 before Winter Break):**
  1. *CIA Triad Breach Analysis & Cyber Career Profile (Unit 1).*
  2. *Wireshark Packet Analysis & UFW Config Lab Report (Unit 2).*
  3. *OpenSSL/GPG Cryptography & TLS Handshake Lab (Unit 3).*
  4. *Vulnerability Scan & DVWA Remediation Report (Unit 4, Due Dec 24).*
* **Semester 2 Projects & AP Prep Milestones:**
  1. *MITRE ATT&CK Mapping & Snort IDS Lab Report (Unit 5).*
  2. *IAM Policy Design & Password Auditing Lab (Unit 6).*
  3. *Digital Forensics Challenge & Incident Report (Unit 7).*
  4. *School Security Policy Document (AUP + Password Policy, Unit 8) + Full Mock AP Exam (Due Apr 30).*
  5. *Post-AP Blue-Team Capstone Defense Brief (Due May 13 before Spring Break).*

---

## 8. List of Trips
*(None scheduled for CS; Trip Weeks accounted for in pacing below)*

---

## 9. List of Internships & Events
* **PicoCTF / Hour of Code Cyber Challenge (December).**
* **College Board AP Cybersecurity Exam (Early May).**
* **Senior Cybersecurity Showcase (Early June, before Jun 7–15 Final Exams).**

---

## 10. Grading Criteria

| Category | Weight | Examples |
| :--- | :---: | :--- |
| **Hands-on Lab Practicals** | 35% | Wireshark analysis, Autopsy forensics, vulnerability scans, Snort rules. |
| **Unit Projects & Reports** | 25% | Incident report, IAM policy design, security policy document, Capstone. |
| **Unit Tests & Quizzes** | 25% | Conceptual exams, AP-style MCQ & FRQ practice. |
| **Participation & CTF Challenges** | 15% | TryHackMe progress, class activities, PicoCTF competitions. |
| **Total** | **100%** | |

---

## 11. Curriculum Outline — Semester 1 (Calendar-Aligned)

| Month | Calendar Disruptions & Capacity | Big Idea / Unit | Learning Objective | Teaching Strategies | Materials & Resources | Assignments / Deliverables | Method of Evaluation |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **September** | Staggered start (**Gr 11–12: Sep 6**). *(Full Capacity)* | **Unit 1:** Foundations (BI 1) | Apply CIA Triad, analyze threat actors, explore ethics & NIST NICE careers; onboard TryHackMe. | Case studies, jigsaw, debate. | TryHackMe, Timeline.js, NIST NICE. | CIA scenario lab; Career Profile. | Unit 1 Test (40%), Scenario (30%), Career (30%). |
| **October** | **Oct 6 & 8** off; **Oct 11–15** Trip Wk #1; **Oct 19–21** Wellness. *(Light)* | **Unit 2:** Network Security (BI 2) | Analyze OSI/TCP-IP, inspect traffic in Wireshark, scan with Nmap, configure UFW rules & VPNs. | Live demo, config labs, `.pcap` analysis. | Wireshark, Nmap, Ubuntu VM, OpenVPN. | Protocol lab, UFW rules, TryHackMe Net rooms. | Wireshark practical (50%), lab report (30%). |
| **November** | **Nov 8–12** Mid-Sem 1; **Nov 15–18** Career Wk; **Nov 26** Parents Mtg; **Nov 29–30** Trip Wk #2. *(Light)* | **Unit 3:** Cryptography (BI 3) | Implement symmetric/asymmetric encryption, hashing, digital signatures, PKI, and TLS/HTTPS. | CLI labs, browser cert inspection. | OpenSSL, GPG, Wireshark, Linux. | Crypto lab, TLS handshake capture. | Mid-Sem 1 Exam, Crypto lab (50%), Quiz (30%). |
| **December** | **Dec 1–3** Trip Wk #2; **Dec 24** Sem 1 Projects Due; **Dec 27–31** Winter Break. *(Full → Buffer)* | **Unit 4:** System & App Sec (BI 4) | Harden Linux/Windows VMs, scan vulnerabilities, explore OWASP Top 10 on DVWA, fix insecure code. | Scan lab, DVWA sandbox, code review. | OpenVAS/Nessus, DVWA, PicoCTF. | *Project:* Vulnerability & DVWA Report *(Due Dec 24)*. | Vuln report (40%), DVWA doc (30%). |
| **January** | **Jan 6–7** Coptic Xmas; **Jan 9–14** MOE G11; **Jan 13–21** Sem 1 Exams; **Jan 24–31** Break. *(Exams)* | **Review & Exams** | Review Units 1–4 and complete cumulative Mid-Year AP-style mock assessment. | Guided review, MCQ/FRQ drills. | AP Classroom, PicoCTF. | Mid-Year Review Packet. | **Semester 1 Final / Mid-Year Mock**. |

---

## 12. Curriculum Outline — Semester 2 (Calendar-Aligned, AP Exam Track)

| Month | Calendar Disruptions & Capacity | Big Idea / Unit | Learning Objective | Teaching Strategies | Materials & Resources | Assignments / Deliverables | Method of Evaluation |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **February** | **Feb 1–4** Mid-Year Break; **Feb 7–8** Ramadan starts; **Feb 16** Parents Mtg. *(Ramadan — Light)* | **Unit 5:** Threats & Defenses (BI 5) | Map breaches to Kill Chain & MITRE ATT&CK; analyze malware in Any.run; configure Snort IDS/SIEM. | Sandbox demo, Ramadan-paced mapping. | Any.run, ATT&CK Nav, Snort, Elastic. | ATT&CK report; Snort IDS lab. | Report (30%), Snort lab (30%). |
| **March** | **Mar 1–8** Ramadan; **Mar 9–12** Eid el Fitr; **Mar 14–18** MOE Monthly. *(Ramadan → Full)* | **Unit 6:** IAM & Auth (BI 6) | Compare auth factors, crack hashes, configure TOTP MFA, design least-privilege IAM & OAuth flows. | Hands-on auditing, design lab. | Hashcat / John, FreeOTP, TryHackMe. | IAM Policy Project; Password cracking lab. | IAM project (40%), lab report (30%). |
| **April** | **Apr 4–8** Mid-Sem 2; **Apr 11–15** Upper Trip Wk; **Apr 25** Sinai Lib. Day. *(AP Sprint)* | **Units 7–9:** IR, Risk & AP Prep | Run NIST IR lifecycle & Autopsy/Volatility forensics; draft security policies; complete **Full AP Mock Exam**. | Forensics lab, tabletop, timed FRQs. | Autopsy, Volatility, NIST CSF, AP Classroom. | Forensics Report + Policy Doc + **Full Mock Exam (Due Apr 30)**. | Mid-Sem 2 Exam, Mock AP score. |
| **May** | **May 3** Sham El Neseem; **Early May AP Exam Window**; **May 13** Projects Due; **May 16–20** Eid al-Adha; **May 22–27** MOE G11. | **AP Exam & Capstone** | Sit for the **College Board AP Cybersecurity Exam**; complete Post-AP Blue-Team Defense Brief. | Exam debrief, capstone studio. | AP Exam materials, Lab VMs. | **AP Cyber Exam (Early May)** + *Capstone Brief (Due May 13)*. | Capstone rubric. |
| **June** | **Jun 6–7** Hijri New Year; **Jun 7–15** Final Exams (G4–12). *(Showcase & Exams)* | **Showcase & Exams** | Present Blue-Team Capstone briefs and sit for Semester 2 final evaluation. | Showcase demos, review. | Projector, Classroom. | Showcase Demo & Final Exam. | **Semester 2 Final Exam**. |

---

## 13. Notes & Changes
* **Calendar & AP Exam Aligned (2026–2027):** All 8 Big Ideas and the **Full Mock AP Exam** conclude by **April 30**, ahead of the **early May College Board AP Cybersecurity Exam**. Respects MEAS Trip Weeks, Ramadan pacing (**Feb 7–Mar 8**), **MOE G11 exams**, **Dec 24 / May 13** school project deadlines, and **Jun 7–15** final exams.
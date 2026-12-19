"""Builds one user manual per role. Edit the text here, then run: python scripts/build_user_manual.py

The pages listed for a role must match its menu in web/src/components/Layout.tsx.
"""
import html
import pathlib
import re

ROOT = pathlib.Path(__file__).resolve().parent.parent

ROLES = {
    'investigator': ('Investigator', 'You work fraud alerts and cases: you find suspect accounts, follow the money, and ask banks to act.'),
    'supervisor': ('Supervisor', 'You oversee the investigators: you approve bank action requests, move escalated cases, reopen closed ones and can verify customer reports.'),
    'bank_analyst': ('Bank analyst', 'You are the bank\'s own desk: you check customers\' scam reports, record what the bank did on action requests, and record appeals.'),
    'admin': ('Admin', 'You decide who may use MuleGraph. You can read the work of every organisation, with names and UPI IDs masked.'),
    'auditor': ('Auditor', 'You check the work of every organisation, with names and UPI IDs masked. You change nothing.'),
}
WORKERS = ('investigator', 'supervisor')          # work cases
READERS = ('investigator', 'supervisor', 'admin', 'auditor')  # read cases
OVERSIGHT = ('admin', 'auditor')                  # see every organisation, masked
SIMULATORS = ('investigator', 'supervisor', 'admin')

HOW = [
    '**Payments come in.** Each new payment is recorded and the accounts in it are scored.',
    '**Risky accounts raise an alert**, with a score, the reasons behind it and the payments.',
    '**A person investigates.** A case is opened and the money is followed through the account\'s network.',
    '**Victims report.** A customer\'s report goes to their bank, which checks the payment and verifies or rejects it.',
    '**The bank is asked to act.** A supervisor approves the request, then the bank accepts or declines it.',
    '**The holder can object.** The bank records an appeal and the hold is upheld or released.',
    '**The case is closed.** The result is recorded and helps the model learn.',
]


def page(name, purpose, see=(), do=()):
    return (name, purpose, [x for x in see if x], [x for x in do if x])


# ---------- web console pages, in menu order ----------

def web_pages(r):
    work, read, over = r in WORKERS, r in READERS, r in OVERSIGHT
    desk, boss = r == 'bank_analyst', r == 'supervisor'
    groups = []

    monitor = [page(
        'Dashboard', 'Your starting page: what is happening right now.',
        ['Totals: transactions, accounts analysed, potential risk accounts and suspicious networks.',
         'The weekly **Transaction trend** and the **Risk distribution** of accounts.',
         '**Recent transactions** as they arrive, and **Realtime alerts** for High-risk payments.'],
        ['Choose **View all** to open Transactions.',
         'Choose **Start Live Simulation** or **Stop** to create demo payments.' if r in SIMULATORS else None])]
    if read:
        monitor.append(page(
            'Alert queue', 'One alert per suspect account, highest priority first.',
            ['Filters for **All** or **Assigned to me**, and for the High or Medium tier.',
             '**Who holds what**: how many alerts each person has, and how many nobody has taken.' if boss else None],
            ['**Take**: assign the alert to yourself.',
             '**Open case**: start a case for the account.',
             '**Escalate**: flag the alert for a supervisor.',
             '**Snooze**: hide it for 4 hours. You must say why.',
             '**Dismiss**: close it with a reason: legitimate activity, merchant, group collection, duplicate or other.'] if work else
            ['You can read the queue. You cannot take or close alerts.']))
    monitor += [
        page('Alerts', 'Accounts whose payments match two mule patterns.',
             ['**Fast cash-out**: money is sent on soon after it arrives.',
              '**Pass-through**: most of what is collected is paid out.'],
             ['Filter by pattern and open an account to look closer.']),
        page('Transactions', 'Every recorded payment, newest first.',
             ['Transaction ID, date and time, sender, receiver, amount and risk.',
              'Payments marked **by amount** were not scored; their band comes from the amount only.'],
             ['Search the list.', 'Download the listed payments as a CSV file.']),
        page('Analytics', 'How well the model did in testing, and whether it still fits the data.',
             ['The live model with its precision, recall and PR-AUC.',
              'A comparison with the other models that were tried.',
              '**Registered models**: every saved model with its scores; the one marked **Live** scores payments.',
              '**Data drift**: how far today\'s accounts have moved from the training data, and the last weekly check. Above 0.2 means the model needs checking.',
              '**Investigator labels**: the decisions recorded each month.',
              'These figures come from synthetic data, not real bank payments.'],
             ['**Promote** makes another model live, after you confirm. **Roll back to this** returns to the one that was live before.'] if r == 'admin' else
             ['Only an Admin can change the live model.']),
    ]
    groups.append(('Monitor', monitor))

    inv = []
    if read:
        inv.append(page(
            'Cases', 'The list of fraud cases.',
            ['Case ID, suspect account, incident type, amount, date, owner, status and amount band.'],
            ['Switch between **All cases** and **My cases**.', 'Search, and filter by status or amount band.',
             'Choose **Create Manual Case** and enter the suspect account, incident type, description and amount.' if work else None,
             'Choose **Open** to see a case.']))
        inv.append(page(
            'Case page', 'Everything about one case. It opens from the Cases list.',
            ['Type, suspect, priority, owner and status.', 'A **Timeline** of everything that happened.',
             '**Evidence** button for files linked to the case.'],
            ['Move the case on with **Next steps**: new, triage, investigating, escalated, closed.',
             'Add comments.', 'Download a **PDF report**.',
             '**Ask a bank to act…** (the case must be at investigating or later): choose hold, debit freeze or monitor, and give the legal basis. A hold or freeze needs an NCRP acknowledgement, police notice, court order or corroborated (L2) complaint.',
             '**Close the case…** and choose a result: confirmed mule, unwitting mule, victim account, false positive, insufficient evidence or commercial dispute. You must own the case.' if r == 'investigator' else
             '**Close the case…** (any case) and choose a result: confirmed mule, unwitting mule, victim account, false positive, insufficient evidence or commercial dispute.',
             '**Reopen** closed cases and move escalated ones. Only supervisors can.' if boss else None]
            if work else ['You can read the case. You cannot change it.']))
        inv.append(page(
            'Complaints', 'What victims have reported. A complaint is a signal to weigh, not proof.',
            ['Reference, victim account, payee, verified amount and level.',
             '**L0 Unverified tip**, **L1 Verified** (the payment is real) or **L2 Corroborated** (also backed by the model, a second victim or fast cash-out).'],
            ['**File a complaint**: victim account, payment IDs, scam type, how it was reported, NCRP number and what happened.' if work else None,
             '**Follow the money** (L1 and L2): see where the payment went, hop by hop, and what may still be there.']))
    if desk or work:
        inv.append(page(
            'Customer reports', 'Scam reports customers filed with your bank.' if not r == 'investigator' else 'Scam reports customers filed with your organisation. You can read them.',
            ['The **Waiting** list and earlier decisions.', 'The payment details, a match hint, attached files (not virus-scanned) and messages.'],
            ['**Verify** when the payment is real and left your bank. This raises an alert on the account that was paid.',
             '**Reject** with a reason when it is not.', '**Reply** to the customer. They do not see your name.'] if desk or boss else
            ['A bank analyst or supervisor verifies or rejects reports.']))
    inv.append(page(
        'Bank actions', 'Requests to hold, freeze or release money. No real money moves.',
        ['**Waiting for bank**, **accepted** and **declined** requests for your bank\'s accounts.' if desk else
         '**Needs approval**, **Waiting for bank**, **accepted** and **all** requests.',
         '**review overdue**: an accepted request is past its review date.',
         '**viewed by unconnected staff beforehand**: someone with no link to the case looked at the account first.' if boss or over else None],
        ['**Record what the bank did**, or **Decline**.' if desk else None,
         '**Approve** or **Reject** a request. You cannot approve your own.' if boss else None,
         'Follow your requests. New requests are made from a case page.' if r == 'investigator' else None,
         'Read only.' if over else None]))
    inv.append(page(
        'Appeals', 'Objections from account holders to a hold at their bank.',
        ['Each appeal with its reason, files and decision.', '**past deadline** marks appeals not decided in 7 days.'],
        ['**Record an appeal**: the hold request number and why the holder says it is wrong. Attach up to 3 files.' if desk else None,
         '**Uphold hold**, or **Ask for release** (a supervisor and the bank must still approve). Give a reason. A hold under a police notice or court order can only be upheld.' if work else None,
         'Read only.' if over else None]))
    inv += [
        page('Check UPI', 'Look up a UPI ID or account ID.', ['**Recent checks**: what you looked up before.'],
             ['Enter the ID, choose **Check**, and the account opens.']),
        page('Investigations', 'One account in detail.',
             ['Totals: transactions, senders, receivers, money in and out, and first seen.',
              '**Risk scores** from 0 to 100 with the reasons.', 'Tabs for transaction history, network graph and explanation.',
              'The full UPI ID is hidden for your role.' if over else None],
             ['Search an account ID.',
              'Add or remove a **tag** (merchant, legitimate collection or whitelisted) so a real business is not rated High.' if work or desk else None]),
        page('Networks', 'A picture of who paid whom around one account.',
             ['Accounts as dots and payments as lines.', 'Node, transaction, high-risk and amount totals.',
              'The largest payments, and payments with High-risk accounts.'],
             ['Search an account and click a dot for its details.', '**Investigate** opens that account.', '**Reset** the view or **Export** it as a picture.']),
        page('Timeline', 'Every payment in and out of one account, in order.',
             ['Transaction velocity, average holding time, first seen, fan-in and fan-out.',
              'A warning when the order of payments looks like layering.'],
             ['Search an account.']),
        page('AI Explanations', 'Why the model scored an account.',
             ['The model\'s probability and risk level.', 'What stands out compared with other accounts, and the payment network.',
              'Some accounts are not scored yet.'],
             ['Enter an account ID.']),
    ]
    groups.append(('Investigate', inv))

    ev = []
    if read:
        ev.append(page(
            'Evidence', 'Check that a file is exactly the one registered as evidence.',
            ['The file\'s fingerprint (SHA-256) and whether it matches.',
             'A match shows the file has not changed, not that it is genuine.'],
            ['**Upload File**, then **Check file**.',
             '**Register the chosen file to this case** (opened from a case). Another person then chooses **Verify** or **Dispute**.' if work else None]))
    ev.append(page(
        'Reports', 'A printable report on one account.',
        ['Summary, key findings and, if you choose, the network graph and explanation.'],
        ['Enter an account or UPI ID, generate the report, then **Print / save as PDF**.']))
    groups.append(('Evidence and reports', ev))

    if r in SIMULATORS:
        groups.append(('Data', [page(
            'Dataset', 'Create demo payments.', [],
            ['**Start Fraud Simulation** adds a random payment every 3 seconds. **Stop Stream** ends it.',
             '**Inject a mule ring** sends ten payers, a hub and a cash-out account, so an alert appears.'])]))
    if r == 'admin':
        groups.append(('Administration', [page(
            'Users and roles', 'Who may use MuleGraph, what they may do, and whose accounts they see.',
            ['**Users**, with people waiting for a role first.', '**Organisations** with their UPI handles.', '**Erasure requests** from customers.'],
            ['Give a **role** and **organisation**, or switch access off. Changes work at once. You cannot change your own role.',
             '**New organisation**: name, type and UPI handles.',
             '**Erase** or **Refuse** a customer\'s erasure request. Erasing cannot be undone; reports are kept. A request is on hold while a report is waiting.'])]))

    groups.append(('Your account', [
        page('Your activity', 'What the server has recorded about your own use.',
             ['Accounts you opened, searches and cases.',
              '**Unusual access, last 7 days**: views of accounts with no alert, case or complaint. Worth asking about, not proof.' if boss or over else None],
             ['**Show older** entries.']),
        page('Settings', 'Your account.',
             ['Name, email, role and organisation.', 'Your work: cases opened, reports shared, recently viewed accounts.',
              '**Recent sign-ins**. If you do not recognise one, change your password.']),
    ]))
    return groups


# ---------- Android app, staff ----------

def phone_pages(r):
    work, read, desk = r in WORKERS, r in READERS, r == 'bank_analyst'
    return [
        page('Home', 'Totals, weekly payments, high-risk accounts and recent payments.', [],
             ['Open your cases from the case card.' if read else None, '**Open a case** with the button.' if work else None,
              'Tap your initials for Profile.']),
        page('Check UPI', 'Look up a UPI or account ID and open the account. Recent checks are listed.'),
        page('Mule rings', 'Suspect accounts ranked by risk tier, with search.'),
        page('Alerts', 'Your Alerts tab shows the bank actions.' if desk else
             'Views: **Queue**, **Signals** and **Bank actions**.' if r == 'supervisor' else 'Views: **Queue** and **Signals**.', [],
             ['Record what the bank did, and record appeals.' if desk else None,
              'Take, escalate, snooze or dismiss alerts, and open cases.' if work else None,
              'Approve or reject bank action requests.' if r == 'supervisor' else None]),
        page('Account screen', 'Score, reasons, who paid it and who it paid, with network, timeline, AI explanation and a report you can share.'),
        page('Profile', 'Your details, activity, model analytics and security settings.', [],
             ['Turn on face or fingerprint unlock.', 'Open **Simulator**.' if r in SIMULATORS else None,
              'Open **Users and roles**.' if r == 'admin' else None, 'Open this user manual.']),
    ]


def staff_manual(r):
    name, intro = ROLES[r]
    steps = {
        'investigator': ['Open the **Alert queue** and **Take** an alert.', 'Look at the account in **Investigations**, **Networks** and **Timeline**.',
                         '**Open case** and move it to investigating.', 'Register evidence and, if justified, **Ask a bank to act…**.', 'Close the case with a result.'],
        'supervisor': ['Check **Who holds what** in the **Alert queue**.', 'Open **Bank actions** and approve or reject what needs approval.',
                       'Look at escalated cases.', 'Verify or reject waiting **Customer reports**.', 'Review unusual access in **Your activity**.'],
        'bank_analyst': ['Open **Customer reports** and check the waiting ones against your records.', '**Verify** or **Reject** each.',
                         'Open **Bank actions**, do each accepted action in your own banking system, and record it here.', 'Record **Appeals** from account holders.'],
        'admin': ['Open **Users and roles** and give waiting people a role and organisation.', 'Switch off people who have left.', 'Decide customers\' erasure requests.'],
        'auditor': ['Read cases, alerts, bank actions and appeals.', 'Review unusual access in **Your activity**.'],
    }[r]
    start = [
        'Create an account with email and password, or Google, and verify your email.',
        'An Admin gives you a role. Until then you see only a waiting page.' if r != 'admin' else
        'The first Admin is set up by whoever runs the server.',
        'You see every organisation, with names and UPI IDs masked.' if r in OVERSIGHT else 'You see only your own organisation\'s data.',
    ]
    tips = [
        'A score is a lead, not proof. Read the reasons and the payments before you act.',
        'Your searches and the accounts you open are recorded.',
        'The Android app signs you out after 30 minutes without a touch and blocks screenshots.',
        'A missing menu item means your role does not include it.',
        '"Can\'t reach the MuleGraph server": check your connection and that the server is running.',
    ]
    return (name, intro, [
        ('How MuleGraph works', HOW, True),
        ('Getting started', start, False),
        ('Your daily work', steps, True),
    ], web_pages(r) + [('On the Android app', phone_pages(r))], tips)


# ---------- customer ----------

def customer_manual():
    pages = [
        ('Your screens', [
            page('Sign in and create account', 'Where you start.', [], ['Create an account or sign in.', 'Reset a forgotten password.']),
            page('Verify your email and mobile number', 'Needed before you can report.', [],
                 ['Open the link sent to your email.', 'Enter your mobile number, choose **Send code** and type the 6-digit code. In this demo no SMS is sent: the person running the server reads the code from the server console.']),
            page('Report a scam', 'Tell your bank about a payment to a scammer.',
                 ['Up to 3 screenshots or PDFs, 5 MB each.'],
                 ['Enter your bank, the UTR or transaction ID, amount, date and time, and the account you paid from.',
                  'Enter the scammer\'s UPI ID, phone or account, the kind of scam and what happened. Add your NCRP number if you have one.',
                  'Attach proof, tick the declaration, complete the "I am not a robot" check and submit.',
                  'You can send 3 reports a day. After 3 rejected reports your account is paused until a supervisor clears it.']),
            page('My reports', 'Where each report stands.',
                 ['**Received**: not reviewed yet. **Verified**: your bank confirmed the payment. **Not accepted**: your bank could not accept it. **Withdrawn**: you withdrew it.'],
                 ['Use **Messages with your bank** to ask or answer questions.', '**Withdraw this report** within 24 hours.']),
            page('Notifications', 'What happened to your reports.', ['A message when your report is received, verified, not accepted or answered.'],
                 ['On the web it is in the menu; on the phone tap the bell.']),
            page('Check before you pay', 'Check a UPI ID before sending money. No money moves here.',
                 ['**none**, **caution** or **high-risk**, with advice. "None" means nothing is known against it, not that it is safe.'],
                 ['Enter the UPI ID and choose **Check**. You can check 20 times a day.']),
            page('Profile', 'Your details, privacy and security.', [],
                 ['Change your name.', 'Turn email updates on (simulated) and **Download my data**.',
                  '**Ask to erase my details**: an Admin decides. It waits while a report is with your bank. Reports are kept.',
                  '**Sign out on all devices** or **Deactivate my account**.', 'Open this user manual.']),
        ]),
    ]
    start = ['Create an account.', 'Verify your email.', 'Verify your mobile number.', 'Report the payment.']
    tips = [
        'If money has just left your account, call **1930** (the cyber crime helpline) and your bank first.',
        'This is a demonstration system. SMS and email are simulated and no screen moves money.',
        'You cannot submit a report until both your email and mobile number are verified.',
    ]
    return ('Customer', 'Your only job here is to report a scam payment. Your bank takes it from there.',
            [('Important', tips[:1], False), ('Getting started', start, True)], pages, tips[1:])


# ---------- rendering ----------

CSS = """
:root{--bg:#eef1ec;--card:#fbfcfa;--ink:#16241f;--muted:#5a6b64;--line:#d5dcd6;--link:#2f45c5}
@media(prefers-color-scheme:dark){:root{--bg:#111a17;--card:#17231f;--ink:#e6ece8;--muted:#9fb0a8;--line:#2c3b35;--link:#9aa8ff}}
body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.6 system-ui,-apple-system,Segoe UI,Roboto,sans-serif}
main{max-width:820px;margin:0 auto;padding:24px 16px 64px}
h1{font-size:1.8rem;margin:8px 0}h2{font-size:1.35rem;margin:40px 0 8px;padding-top:16px;border-top:2px solid var(--line)}
a{color:var(--link)}nav,section{background:var(--card);border:1px solid var(--line);border-radius:6px;padding:12px 16px;margin:14px 0}
h3{font-size:1.1rem;margin:0 0 4px}h4{font-size:.8rem;margin:10px 0 0;color:var(--muted)}section p{margin:0}ul,ol{margin:6px 0;padding-left:22px}
"""


def inline(text):
    return re.sub(r'\*\*([^*]+)\*\*', r'<strong>\1</strong>', html.escape(text, quote=False))


def slug(text):
    return re.sub(r'[^a-z0-9]+', '-', text.lower()).strip('-')


def items(rows, ordered=False):
    tag = 'ol' if ordered else 'ul'
    return f'<{tag}>' + ''.join(f'<li>{inline(x)}</li>' for x in rows) + f'</{tag}>'


def render(manual):
    name, intro, lists, groups, tips = manual
    body = [f'<h1>MuleGraph user manual: {name}</h1>', f'<p>{inline(intro)}</p>']
    toc = [f'<li><a href="#{slug(t)}">{t}</a></li>' for t, _, _ in lists]
    for group, pages in groups:
        links = ', '.join(f'<a href="#{slug(group + " " + p[0])}">{html.escape(p[0])}</a>' for p in pages)
        toc.append(f'<li><a href="#{slug(group)}">{group}</a>: {links}</li>')
    toc.append('<li><a href="#good-to-know">Good to know</a></li>')
    body.append('<nav aria-label="Contents"><strong>Contents</strong><ul>' + ''.join(toc) + '</ul></nav>')
    for title, rows, ordered in lists:
        body.append(f'<h2 id="{slug(title)}">{title}</h2>' + items(rows, ordered))
    for group, pages in groups:
        body.append(f'<h2 id="{slug(group)}">{group}</h2>')
        for title, purpose, see, do in pages:
            block = [f'<section id="{slug(group + " " + title)}"><h3>{html.escape(title)}</h3><p>{inline(purpose)}</p>']
            if see:
                block.append('<h4>What you see</h4>' + items(see))
            if do:
                block.append('<h4>What you can do</h4>' + items(do))
            body.append(''.join(block) + '</section>')
    body.append('<h2 id="good-to-know">Good to know</h2>' + items(tips))
    return (f'<!doctype html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n'
            f'<meta name="viewport" content="width=device-width, initial-scale=1">\n'
            f'<title>MuleGraph user manual: {name}</title>\n<style>{CSS}</style>\n</head>\n<body>\n<main>\n'
            + '\n'.join(body) + '\n</main>\n</body>\n</html>\n')


def write(path, text):
    target = ROOT / path
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(text, encoding='utf-8', newline='\n')


if __name__ == '__main__':
    customer = render(customer_manual())
    write('customer-portal/public/user-manual.html', customer)
    write('mobile/assets/manual/customer.html', customer)
    for role in ROLES:
        page_html = render(staff_manual(role))
        write(f'web/public/manual/{role}.html', page_html)
        write(f'mobile/assets/manual/{role}.html', page_html)
    print(f'{len(ROLES) + 1} manuals written')

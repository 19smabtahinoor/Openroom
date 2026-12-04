import { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { Logo } from '../components/ui';
import { SiteFooter } from '../components/SiteFooter';
import '@fontsource-variable/bricolage-grotesque';
import { PAYWALL } from '../lib/pro';

// Fill in to show a contact address on both pages.
const CONTACT_EMAIL = '';
const SITE = 'https://openroom.ancode.space';
const UPDATED = 'December 4, 2026';

function Contact() {
  return CONTACT_EMAIL ? (
    <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>
  ) : (
    <span>the contact details listed on ancode.space</span>
  );
}

function LegalLayout({ title, intro, sections }) {
  useEffect(() => {
    document.title = `${title} · Openroom`;
    document.documentElement.classList.add('theme-dark');
    window.scrollTo(0, 0);
    return () => document.documentElement.classList.remove('theme-dark');
  }, [title]);

  return (
    <div className="hx lg">
      <div className="hx-glow" aria-hidden="true" />
      <header className="hx-nav">
        <Link to="/" aria-label="Openroom home">
          <Logo size={34} dark />
        </Link>
        <Link to="/" className="hx-ghost">
          <ArrowLeft size={16} /> Back to Openroom
        </Link>
      </header>

      <main className="lg-main">
        <div className="lg-head">
          <span className="hx-chip">
            <i /> Last updated {UPDATED}
          </span>
          <h1>{title}</h1>
          <p>{intro}</p>
        </div>

        <div className="lg-body">
          <nav className="lg-toc" aria-label="On this page">
            <strong>On this page</strong>
            {sections.map((s, i) => (
              <a key={s.id} href={`#${s.id}`}>
                <span>{String(i + 1).padStart(2, '0')}</span> {s.title}
              </a>
            ))}
          </nav>
          <article className="lg-article">
            {sections.map((s, i) => (
              <section key={s.id} id={s.id}>
                <h2>
                  <span>{String(i + 1).padStart(2, '0')}</span> {s.title}
                </h2>
                {s.body}
              </section>
            ))}
          </article>
        </div>
      </main>

      <SiteFooter />
    </div>
  );
}

export function Privacy() {
  const sections = [
    {
      id: 'summary',
      title: 'The short version',
      body: (
        <ul>
          <li>Your audio and video go directly between the people in a call (peer-to-peer). We don't record them or store them.</li>
          <li>We use your Google account only to show your name and photo in meetings and to make sure only signed-in people can join.</li>
          <li>Chat messages, whiteboard drawings and AI-notes transcripts are kept only while a meeting room is open, and are deleted automatically shortly after it closes.</li>
          <li>If someone turns on AI notes, everyone in the call is told, and the transcript is sent to Google's Gemini AI to write the summary.</li>
          <li>We don't sell your data, show ads or track you across other websites.</li>
        </ul>
      ),
    },
    {
      id: 'collect',
      title: 'Information we collect',
      body: (
        <>
          <p>
            <strong>Account information.</strong> When you sign in with Google, our sign-in provider Clerk receives your
            name, email address and profile photo from Google. Openroom uses your name and photo so other participants
            can see who you are. Your email address is visible only to you, in your account menu.
          </p>
          <p>
            <strong>Meeting information.</strong> To run a meeting, our server temporarily handles the meeting code, your
            display name and photo, whether your microphone and camera are on, raised hands, reactions, and the technical
            connection details your browser needs to reach other participants.
          </p>
          <p>
            <strong>Chat messages.</strong> In-call messages pass through our server so everyone in the call and people
            who join later can see them. They are kept only in a short-lived meeting data store and are deleted
            automatically a few minutes after the last person leaves the meeting.
          </p>
          <p>
            <strong>Whiteboard.</strong> What people draw or write on a meeting's whiteboard is stored with the meeting so
            everyone, including people who join later, sees the same board. It's deleted with the meeting room.
          </p>
          <p>
            <strong>AI notes.</strong> When someone turns on AI notes, everyone in the call is told. While notes are
            on, each participant's browser turns their own speech into text, and those sentences are stored with the
            meeting, with the speaker's name, as a transcript that everyone in the call can read. When someone asks for a
            summary, the transcript is sent to Google, whose Gemini model writes it. The transcript and summary are
            deleted with the meeting room.
          </p>
          {PAYWALL && (<p>
            <strong>Openroom Pro.</strong> Pro is bought through SupportKori, which handles the payment; we don't receive
            your card or mobile-wallet details. We use the email address you give with your payment to switch Pro on for
            your Openroom account, and we store the date your Pro ends with your account at Clerk.
          </p>)}
          <p>
            <strong>Usage totals.</strong> We keep running totals of how many meetings have been held, how long they
            lasted, how much time people have spent in them together, and how many people are in meetings right now.
            These are plain sums, shown on our home page. They don't include names, meeting codes or anything that
            identifies you or a meeting.
          </p>
          <p>
            <strong>Information stored in your browser.</strong> Your display name, device and noise-cancellation
            preferences, scheduled meetings and recently joined rooms are saved in your browser's local storage on your
            device. They are not sent to our servers, and you can clear them at any time by clearing your browser's site
            data.
          </p>
        </>
      ),
    },
    {
      id: 'media',
      title: 'Audio, video and screen sharing',
      body: (
        <>
          <p>
            Openroom uses WebRTC, so your camera, microphone and screen share are sent directly to the other participants'
            browsers, encrypted in transit (DTLS-SRTP). Our server never receives your media. When a direct connection
            isn't possible, encrypted media may pass through a relay (TURN) server, which forwards it without being able
            to decrypt it.
          </p>
          <p>
            We don't record meetings. Other participants could still record their own screens, so only share what you're
            comfortable sharing.
          </p>
          <p>
            <strong>Live captions and AI notes</strong> use your browser's built-in speech recognition. In some browsers,
            such as Chrome, this sends your speech to the browser maker (for example Google) to be transcribed. It only runs
            while someone in the call has turned on captions or AI notes, and only while your microphone is on.
          </p>
        </>
      ),
    },
    {
      id: 'use',
      title: 'How we use information',
      body: (
        <ul>
          <li>To connect you to meetings and show you to the other participants.</li>
          <li>To verify that people joining are signed in, and to let hosts admit, mute or remove participants.</li>
          <li>To keep the service running, secure and free from abuse.</li>
        </ul>
      ),
    },
    {
      id: 'share',
      title: 'Who we share it with',
      body: (
        <>
          <p>We share information only with the services needed to run Openroom:</p>
          <ul>
            <li>
              <strong>Clerk</strong> handles sign-in and stores your account. See{' '}
              <a href="https://clerk.com/legal/privacy" target="_blank" rel="noreferrer">
                Clerk's privacy policy
              </a>
              .
            </li>
            <li>
              <strong>Google</strong> provides "Sign in with Google" and public STUN servers that help browsers find a
              route to each other. See{' '}
              <a href="https://policies.google.com/privacy" target="_blank" rel="noreferrer">
                Google's privacy policy
              </a>
              .
            </li>
            <li>
              <strong>Google</strong> also receives a meeting's transcript when someone asks for an AI summary, which its
              Gemini model writes under the{' '}
              <a href="https://ai.google.dev/gemini-api/terms" target="_blank" rel="noreferrer">
                Gemini API terms
              </a>
              .
            </li>
            {PAYWALL && (
              <li>
                <strong>SupportKori</strong> processes payments for Openroom Pro.
              </li>
            )}
            <li>
              <strong>Vercel</strong> hosts the website and the server that relays signaling and chat, and{' '}
              <strong>Upstash</strong> provides the short-lived data store that holds meeting state while a meeting is
              running.
            </li>
          </ul>
          <p>We may also disclose information if the law requires it.</p>
        </>
      ),
    },
    {
      id: 'cookies',
      title: 'Cookies',
      body: (
        <p>
          Clerk sets cookies that keep you signed in. Openroom itself doesn't use advertising or analytics cookies.
        </p>
      ),
    },
    {
      id: 'retention',
      title: 'How long we keep it',
      body: (
        <p>
          Meeting data, chat, whiteboard drawings, transcripts and summaries are kept only for as long as the meeting
          room is open, and are deleted automatically a few minutes after the last person leaves. Download the notes or
          the whiteboard if you want to keep them. Your account stays
          with Clerk until you delete it. You can delete your account from <em>Manage account</em> in the app, or ask us
          to delete it for you.
        </p>
      ),
    },
    {
      id: 'rights',
      title: 'Your choices and rights',
      body: (
        <ul>
          <li>Turn your camera and microphone on or off at any time, before or during a meeting.</li>
          <li>Sign out, or delete your account, from the account menu.</li>
          <li>Clear the data stored in your browser from your browser's settings.</li>
          <li>
            Ask us for a copy of your data, or to correct or delete it, by contacting <Contact />.
          </li>
        </ul>
      ),
    },
    {
      id: 'children',
      title: 'Children',
      body: <p>Openroom isn't intended for children under 13, and we don't knowingly collect their information.</p>,
    },
    {
      id: 'changes',
      title: 'Changes and contact',
      body: (
        <p>
          If we change this policy, we'll update the date at the top of this page. Questions? Contact us at <Contact />.
        </p>
      ),
    },
  ];
  return (
    <LegalLayout
      title="Privacy Policy"
      intro={`This policy explains what information Openroom (${SITE}) collects when you use it, and what we do with it.`}
      sections={sections}
    />
  );
}

export function Terms() {
  const sections = [
    {
      id: 'agreement',
      title: 'Agreement',
      body: (
        <p>
          By using Openroom ({SITE}) you agree to these terms. If you don't agree, please don't use the service.
        </p>
      ),
    },
    {
      id: 'service',
      title: 'The service',
      body: (
        <>
          <p>
            Openroom lets you hold video meetings in your browser. Meetings have no time limit: a room stays open for as
            long as at least one person is in it. The service is free and provided as it is. We may change, pause or
            stop any part of it at any time.
          </p>
          <p>
            Call quality depends on your device, browser and network. We can't guarantee that every call will connect or
            run without interruption.
          </p>
        </>
      ),
    },
    !PAYWALL && {
      id: 'ai',
      title: 'AI notes',
      body: (
        <p>
          AI notes are written by an AI model from automatic speech recognition, so they can contain mistakes or leave
          things out. Check anything important before you rely on it.
        </p>
      ),
    },
    PAYWALL && {
      id: 'pro',
      title: 'Openroom Pro',
      body: (
        <>
          <p>
            Calls are free. Openroom Pro is a paid plan that adds the shared whiteboard and AI meeting notes. It costs
            ৳249 for one month and is bought through SupportKori. Pro doesn't renew automatically: to keep it, buy
            another month.
          </p>
          <p>
            Pro is switched on for the Openroom account whose email address you give when you pay, once the payment is
            confirmed. If it hasn't been switched on, or you used a different email address, contact us at{' '}
            <Contact /> with your payment details.
          </p>
          <p>
            AI notes are written by an AI model from automatic speech recognition, so they can contain mistakes or
            leave things out. Check anything important before you rely on it.
          </p>
        </>
      ),
    },
    {
      id: 'account',
      title: 'Your account',
      body: (
        <p>
          You need to sign in with a Google account to join meetings. You're responsible for activity on your account,
          and you must be at least 13 years old (or the minimum age in your country) to use Openroom.
        </p>
      ),
    },
    {
      id: 'conduct',
      title: 'Acceptable use',
      body: (
        <>
          <p>When you use Openroom, you agree not to:</p>
          <ul>
            <li>break the law, or help anyone else break it;</li>
            <li>harass, threaten, impersonate or harm other people;</li>
            <li>share content that is illegal, sexually exploits minors, or infringes someone else's rights;</li>
            <li>record other participants without their consent where the law requires it;</li>
            <li>join meetings you weren't invited to, or try to get into other people's accounts;</li>
            <li>attack, overload, scrape or reverse-engineer the service, or get around its security.</li>
          </ul>
          <p>We may remove access for anyone who breaks these rules.</p>
        </>
      ),
    },
    {
      id: 'hosts',
      title: 'Meeting hosts',
      body: (
        <p>
          The first person in a meeting becomes its host and can admit, mute or remove participants and change meeting
          settings. Hosts are responsible for the meetings they run and for who they let in.
        </p>
      ),
    },
    {
      id: 'content',
      title: 'Your content',
      body: (
        <p>
          You keep ownership of everything you say, show or share in a meeting. We don't claim any rights to it. Because
          audio and video go directly between participants, we don't see or store it. Chat messages, whiteboard drawings
          and AI-notes transcripts are kept only until the meeting room closes.
        </p>
      ),
    },
    {
      id: 'thirdparty',
      title: 'Third-party services',
      body: (
        <p>
          Sign-in is provided by Clerk and Google, {PAYWALL && 'payments for Pro by SupportKori, '}and AI summaries by Google Gemini. Their
          own terms apply to those services. We aren't responsible for
          third-party services or websites linked from Openroom.
        </p>
      ),
    },
    {
      id: 'liability',
      title: 'Disclaimers and liability',
      body: (
        <>
          <p>
            Openroom is provided "as is" and "as available", without warranties of any kind, to the extent the law allows.
          </p>
          <p>
            To the extent the law allows, we aren't liable for any indirect, incidental or consequential damages, or for
            lost data, profits or opportunities, that come from using or not being able to use Openroom.
          </p>
        </>
      ),
    },
    {
      id: 'termination',
      title: 'Ending your use',
      body: (
        <p>
          You can stop using Openroom and delete your account at any time. We may suspend or end access if these terms
          are broken or if we need to protect the service or its users.
        </p>
      ),
    },
    {
      id: 'changes',
      title: 'Changes and contact',
      body: (
        <p>
          We may update these terms. When we do, we'll change the date at the top of this page, and continuing to use
          Openroom means you accept the updated terms. Questions? Contact us at <Contact />.
        </p>
      ),
    },
  ].filter(Boolean);
  return (
    <LegalLayout
      title="Terms of Service"
      intro="These terms set out the rules for using Openroom. Please read them along with our Privacy Policy."
      sections={sections}
    />
  );
}

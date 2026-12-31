import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { churchAddress, directions, serviceCalendar, serviceDetails, upcomingServices, type WorshipService } from '../lib/worshipServices';
import { readWorshipSchedule, worshipScheduleUpdated } from '../lib/worshipApi';
import './worship-welcome.css';

// The MCJC site and its ministry welcome pages run together in the local preview.
const church = import.meta.env.DEV && window.location.hostname === '127.0.0.1'
  ? 'http://127.0.0.1:4218'
  : 'https://mcjcchurch.com';
const contact = church + '/contact?subject=ministries&group=Worship%20Ministry';
const links = [
  ['services', 'Schedule'],
  ['ministry', 'Our ministry'],
  ['visit', 'First visit'],
  ['faq', 'FAQs'],
  ['serve', 'Serve with us'],
];
const photographers = [
  ['Nathan Mullet', 'https://unsplash.com/photos/group-of-people-raising-their-hands-huSG9s2KBu8'],
  ['Keagan Henman', 'https://unsplash.com/photos/two-women-singing-into-microphones-on-stage-A1hMS2tYQPA'],
  ['Amonwat Dumkrut', 'https://unsplash.com/photos/young-adults-gathered-looking-upwards-with-hands-raised-GFjzuJGTDvA'],
  ['Randol Ozoria Santana', 'https://unsplash.com/photos/man-operating-digital-audio-mixing-console-t0Yutuvg_lk'],
  ['Melanie Rosillo Galvan', 'https://unsplash.com/photos/a-person-singing-into-a-microphone-l6wGZt9oCgY'],
];
const ministry = [
  {
    title: 'Choosing the songs',
    body: 'We start with Scripture. Then we try each song together. If a melody is hard to reach, we change the key so more people can sing along.',
    art: 'singing',
    alt: 'A singer leading worship with an open hand',
  },
  {
    title: 'Praying together',
    body: 'Before we pick up our instruments, we pray for each other and for the people coming through the doors that morning.',
    art: 'praying',
    alt: 'People standing together in prayer',
  },
  {
    title: 'Sound and screens',
    body: 'Someone is listening from the back of the room, checking that you can hear the words. Another person is ready with the next line on screen so you can keep singing.',
    art: 'production',
    alt: 'A sound operator at the mixing desk',
  },
];
const questions = [
  ['Do I need to know the songs?', 'No. You can follow the words on screen, join in when you’re ready or simply listen.'],
  ['What should I wear?', 'Wear something you feel comfortable in. There’s no need to dress up for your first Sunday.'],
  ['Can I bring my children?', 'Yes, families are welcome. Ask for a Sunday School teacher when you arrive to find out what’s happening for children that day.'],
  ['Can I serve if I don’t sing?', 'Yes. Our team includes instrumentalists and people who run sound, slides and lighting. Tell us what you enjoy or what you’d like to learn.'],
];

function useWelcomePage() {
  useEffect(() => {
    const title = document.title;
    document.title = 'MCJC Worship Ministry | MCJC Church';
    const changes = [
      ['meta[name="viewport"]', 'content', 'width=device-width, initial-scale=1, viewport-fit=cover'],
      ['meta[name="theme-color"]', 'content', '#131713'],
      ['meta[name="description"]', 'content', 'Join MCJC Church in Caloocan for worship on Sundays at 9 AM. Plan your visit or get in touch with the worship team.'],
      ['link[rel="icon"]', 'href', '/worship/icon.png'],
    ];
    const restore = changes.flatMap(([selector, attr, value]) =>
      Array.from(document.querySelectorAll(selector), element => {
        const previous = element.getAttribute(attr);
        element.setAttribute(attr, value);
        return () => previous === null ? element.removeAttribute(attr) : element.setAttribute(attr, previous);
      }),
    );
    // The first anchor can arrive before this lazy-loaded page is mounted.
    const id = window.location.hash.slice(1);
    if (id) document.getElementById(id)?.scrollIntoView({ behavior: 'instant' });
    return () => {
      document.title = title;
      restore.forEach(reset => reset());
    };
  }, []);
}

const paths = {
  arrow: 'M5 12h14m-6-6 6 6-6 6',
  away: 'M5 19 19 5M6 5h13v13',
  down: 'M12 3v18m-7-7 7 7 7-7',
  more: 'm6 9 6 6 6-6',
  calendar: 'M5 5h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V7q0-2 2-2M7 3v4m10-4v4M3 10h18m-9 3v5m-2.5-2.5h5',
  menu: 'M2 6h20M2 12h20M2 18h20',
  plus: 'M4 12h16M12 4v16',
  close: 'M4 4l16 16M20 4 4 20',
  clock: 'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0M12 6v6l4 2',
  place: 'M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0M15 10a3 3 0 1 1-6 0 3 3 0 0 1 6 0',
};

function Mark({ name }: { name: keyof typeof paths }) {
  return <svg className="ww-mark" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d={paths[name]} /></svg>;
}

function Brand() {
  return <a href={church} className="ww-brand" aria-label="Visit MCJC Church"><img src="/worship/icon.png" width="44" height="44" alt="" /><span>MCJC <span>Worship</span></span></a>;
}

function TeamLink() {
  const { user } = useAuth();
  return <Link className="ww-team" to={user ? '/dashboard' : '/login'}>{user ? 'Dashboard' : 'Team sign in'} <Mark name="away" /></Link>;
}

function Header() {
  const [open, setOpen] = useState(false);
  const toggle = useRef<HTMLButtonElement>(null);
  return (
    <header className="ww-header ww-wrap" onKeyDown={e => {
      if (open && e.key === 'Escape') {
        setOpen(false);
        toggle.current?.focus();
      }
    }} onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false); }}>
      <Brand />
      <button type="button" className="ww-toggle" ref={toggle} aria-label={open ? 'Close menu' : 'Open menu'} aria-expanded={open}
        aria-controls="ww-navigation" onClick={() => setOpen(!open)}>
        <Mark name={open ? 'close' : 'menu'} />
      </button>
      <nav id="ww-navigation" className={open ? 'is-open' : ''} aria-label="Worship ministry">
        {links.map(([id, label]) => <a key={id} href={'#' + id} onClick={() => setOpen(false)}>{label}</a>)}
      </nav>
      <TeamLink />
    </header>
  );
}

function Hero() {
  return (
    <div className="ww-hero">
      <img className="ww-hero-photo" src="/worship/congregation.webp"
        srcSet="/worship/congregation-small.webp 1080w, /worship/congregation.webp 2112w"
        loading="eager" sizes="(max-width: 760px) 100vw, 80vw" width="2112" height="1408"
        alt="People raising their hands as they sing together in church" />
      <Header />
      <div className="ww-wrap ww-intro">
        <div className="ww-copy">
          <a className="ww-eyebrow" href="#services" aria-label="Sundays at 9:00 AM, see worship schedule">
            <svg className="ww-wave" viewBox="0 0 44 24" width="44" height="24" aria-hidden="true">
              {[4, 9, 17, 11, 22, 15, 7, 12, 5].map((size, i) =>
                <path key={i} d={'M' + (i * 5 + 2) + ' ' + (12 - size / 2) + 'v' + size} stroke="currentColor" strokeWidth="2" strokeLinecap="round" />)}
            </svg>
            Sundays at 9:00 AM <Mark name="down" />
          </a>
          <h1>Worship<br /><em>with us.</em></h1>
          <p className="ww-lede">Join us at MCJC Church in Caloocan. Sing along, pray with us or simply listen.</p>
          <div className="ww-actions">
            <a className="ww-button" href="#visit">Plan your visit <Mark name="down" /></a>
            <a className="ww-text" href="#serve">Serve with us <Mark name="down" /></a>
          </div>
        </div>
      </div>
    </div>
  );
}

function CalendarLink({ service }: { service: WorshipService }) {
  return (
    <a className="ww-calendar" href={'data:text/calendar;charset=utf-8,' + encodeURIComponent(serviceCalendar(service, new Date()))}
      download={'MCJC-' + service.day + '-' + serviceDetails(service).start.replace(':', '') + '.ics'}
      aria-label={'Add ' + service.label + ' on ' + serviceDetails(service).date + ' to calendar'}>
      <Mark name="calendar" /> Add to calendar
    </a>
  );
}

function Services() {
  const [expanded, setExpanded] = useState(false);
  const [schedule, setSchedule] = useState<WorshipService[] | null>(null);
  const [retry, setRetry] = useState(0);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let sequence = 0;
    async function refresh() {
      if (document.hidden) return;
      const attempt = ++sequence;
      try {
        const rows = await readWorshipSchedule();
        if (attempt !== sequence) return;
        setSchedule(upcomingServices(rows, new Date()));
        setFailed(false);
      } catch {
        if (attempt !== sequence) return;
        // Never keep an old selection visible when its public status is unknown.
        setSchedule([]);
        setFailed(true);
      }
    }
    const onStorage = (event: StorageEvent) => { if (event.key === worshipScheduleUpdated) void refresh(); };
    void refresh();
    const timer = window.setInterval(refresh, 60000);
    window.addEventListener('storage', onStorage);
    window.addEventListener('focus', refresh);
    window.addEventListener('online', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      sequence++;
      window.clearInterval(timer);
      window.removeEventListener('storage', onStorage);
      window.removeEventListener('focus', refresh);
      window.removeEventListener('online', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [retry]);

  const [next, ...more] = schedule ?? [];
  const details = next && serviceDetails(next);
  return (
    <section className="ww-services" id="services" aria-label="Upcoming gatherings">
      <div className="ww-wrap">
        <div className="ww-service">
          <svg className="ww-church" aria-hidden="true" viewBox="0 0 78 74" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" fill="none">
            <path d="M2 67h74M7 71h64M20 67V34l19-15 19 15v33M15 33l24-19 24 19M39 14V2m-5 5h10M33 67V53a6 6 0 0 1 12 0v14m-6-19v19M10 67V48l10-7M6 48l14-10m48 29V48l-10-7m14 7L58 38M26 49v8m26-8v8M13 52v8m52-8v8" />
            <circle cx="39" cy="33" r="5.5" /><path d="M34 33h10m-5-5v10M13 23l-5-3m12-4-4-6m12 1-2-7m39 19 5-3m-12-4 4-6m-12 1 2-7" />
          </svg>
          <div className="ww-when" aria-live="polite">
            <h2 className="ww-eyebrow">{next?.label ?? 'Sunday worship'}</h2>
            {details ? <time dateTime={details.iso}>{details.date}</time> : <p>Sundays at 9:00 AM</p>}
          </div>
          <div className="ww-place">
            {details && <span><Mark name="clock" /> {details.time} <small>PHT</small></span>}
            <a href={directions} target="_blank" rel="noopener noreferrer" aria-label="Directions to MCJC Church in Caloocan on Google Maps">
              <Mark name="place" /> {details ? 'MCJC Church' : 'MCJC Church, Caloocan'} <Mark name="away" />
            </a>
          </div>
          {details ? <CalendarLink service={next} /> :
            <a href={church + '/events'} className="ww-calendar"><Mark name="calendar" /> Church calendar</a>}
          {more.length > 0 && <button className="ww-more" data-preserve-label-case type="button" aria-controls="ww-dates" aria-expanded={expanded}
            onClick={() => setExpanded(!expanded)}>{expanded ? 'Fewer dates' : 'More dates'} <Mark name="more" /></button>}
        </div>
        {failed && <p className="ww-offline" role="status">
          We couldn’t load individual dates. <button type="button" onClick={() => { setFailed(false); setSchedule(null); setRetry(n => n + 1); }}>Try again</button>
        </p>}
        {more.length > 0 && <ul id="ww-dates" hidden={!expanded}>
          {more.map(event => {
            const info = serviceDetails(event);
            return <li key={event.id}>
              <div><strong>{event.label}</strong>
                <time dateTime={info.iso}>{info.date} <span>{info.time} PHT</span></time>
              </div>
              <CalendarLink service={event} />
            </li>;
          })}
        </ul>}
      </div>
    </section>
  );
}

function Ministry() {
  const [active, setActive] = useState(0);
  return (
    <section className="ww-ministry ww-wrap" id="ministry" aria-labelledby="ww-ministry-title">
      <div>
        <p className="ww-eyebrow">Our ministry</p>
        <h2 className="ww-title" id="ww-ministry-title">Before the first song</h2>
        <p>We’re the singers, musicians and production volunteers at MCJC Church. Our favorite part of Sunday is hearing the whole room sing about Jesus.</p>
        <div className="ww-list">
          {ministry.map(({ title, body, art, alt }, i) => (
            <div key={title}>
              <button type="button" data-preserve-label-case aria-expanded={active === i} aria-disabled={active === i}
                aria-controls={'ww-about-' + i} onClick={() => setActive(i)}>
                {title} <Mark name={active === i ? 'down' : 'arrow'} />
              </button>
              <div id={'ww-about-' + i} hidden={active !== i}>
                {active === i && <div className="ww-art">
                  <img src={'/worship/' + art + '.webp'} alt={alt} loading="lazy" />
                </div>}
                <p>{body}</p>
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

export default function WorshipWelcome() {
  useWelcomePage();
  return (
    <div className="worship-welcome" id="welcome">
      <Hero />
      <main>
        <Services />
        <Ministry />
        <section id="visit" className="ww-visit" aria-labelledby="ww-visit-title">
          <div className="ww-wrap">
            <div>
              <p className="ww-eyebrow">Your first visit</p>
              <h2 id="ww-visit-title" className="ww-title">Your Sunday at MCJC</h2>
              <address>MCJC Church<br />{churchAddress}</address>
              <div className="ww-visit-links">
                <a className="ww-button" href={directions} target="_blank" rel="noopener noreferrer">Get directions <Mark name="away" /></a>
                <a className="ww-text" href={church + '/visit'}>Visit guide <Mark name="arrow" /></a>
              </div>
            </div>
            <div className="ww-tips">
              <h3>Before you come</h3>
              <p>Worship starts at 9:00 AM on Sundays. Come a few minutes early so we can welcome you and help you find a seat. If you have a question about accessibility, <a href={contact}>get in touch</a>.</p>
              <h3>When you arrive</h3>
              <p>Find a seat wherever you feel comfortable. If you’d like someone to show you around, let us know it’s your first time.</p>
              <h3>During worship</h3>
              <p>We sing together, pray and hear a message from Scripture. You’re welcome to sing along or take it all in from your seat.</p>
            </div>
          </div>
        </section>
        <section id="faq" className="ww-faq ww-wrap" aria-labelledby="ww-faq-title">
          <div>
            <p className="ww-eyebrow">FAQs</p>
            <h2 id="ww-faq-title" className="ww-title">Common questions</h2>
            <a href={contact} className="ww-text">Ask a question <Mark name="away" /></a>
          </div>
          <div className="ww-list">
            {questions.map(([q, a]) => <details key={q}><summary>{q}<Mark name="plus" /></summary><p>{a}</p></details>)}
          </div>
        </section>
        <section className="ww-invite" id="serve" aria-labelledby="ww-serve-title">
          <h2 id="ww-serve-title" className="ww-title">Want to serve with us?</h2>
          <p>Do you sing, play an instrument or enjoy working with sound and screens? Tell us what you’d like to try, even if you’re just getting started.</p>
          <a className="ww-button" href={contact}>Contact the worship team <Mark name="away" /></a>
          <a className="ww-sunday" href="#visit">Or say hello after Sunday worship <Mark name="arrow" /></a>
        </section>
      </main>
      <footer>
        <div className="ww-wrap">
          <Brand />
          <a href={church}>MCJC Church <Mark name="away" /></a>
          <a href={church + '/events'}>Church events <Mark name="away" /></a>
          <TeamLink />
        </div>
        <details className="ww-wrap ww-credits">
          <summary>Photo credits</summary>
          <p>Worship scenes from other church communities, shared under the <a href="https://unsplash.com/license">Unsplash License</a>.</p>
          {photographers.map(([name, url]) => <a key={url} href={url}>{name} <Mark name="away" /></a>)}
        </details>
      </footer>
    </div>
  );
}

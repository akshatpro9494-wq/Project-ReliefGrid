import { ArrowRight, Building2, ChevronRight, CircleHelp, MapPin, Package, Phone, Users } from 'lucide-react';
import { t } from '../i18n/translations';
import { useReliefGrid } from '../state/ReliefGridContext';

export function OverviewPortal() {
  const { dataset, mode, metrics, lang, setPortal, liveConnection, publicDataLoading, isOnline, health } = useReliefGrid();
  const hi = lang === 'hi';
  const informational = !import.meta.env.DEV && health?.config.firebaseAccessEnabled !== true;
  const active = dataset.incidents.length > 0;
  const status = informational
    ? hi ? 'राहत सेवाएँ अभी उपलब्ध नहीं हैं' : 'Relief operations are currently unavailable'
    : active
    ? hi ? 'राहत अभियान सक्रिय हैं' : 'Relief operations are active'
    : !isOnline || liveConnection?.reachable === false
      ? hi ? 'वर्तमान स्थिति उपलब्ध नहीं है' : 'Current status unavailable'
      : publicDataLoading
        ? hi ? 'स्थिति देखी जा रही है' : 'Checking current status'
        : t(lang, 'noLiveIncidentsTitle');

  const paths = [
    { to: 'volunteer', Icon: Users, name: hi ? 'स्वयंसेवा करें' : 'Volunteer', detail: hi ? 'उपलब्ध कार्य देखें और अपना विवरण दें।' : 'See published assignments and register your skills.' },
    { to: 'supplier', Icon: Package, name: hi ? 'राहत सामग्री दें' : 'Contribute supplies', detail: hi ? 'उपलब्ध सामग्री और उठाव की जानकारी दें।' : 'Offer goods and specify how they can be handed over.' },
    { to: 'ngo', Icon: Building2, name: hi ? 'संगठन पंजीकृत करें' : 'Register an organization', detail: hi ? 'सत्यापन के लिए अपने संगठन का आवेदन दें।' : 'Submit your organization for verification.' },
  ] as const;

  return (
    <div className="field-home">
      <div className="field-emergency">
        <Phone size={17} aria-hidden="true" />
        <p>{hi ? 'जान को तुरंत खतरा है?' : 'Immediate danger?'} <a href="tel:112">{hi ? '112 पर कॉल करें' : 'Call 112'}</a>. {hi ? 'ReliefGrid से आपातकालीन सेवाएँ नहीं भेजी जातीं।' : 'ReliefGrid does not dispatch emergency services.'}</p>
      </div>
      <div className="field-home-main">
        <section className="field-intro">
          <h1>{hi ? <>ज़रूरत की जगह पर,<br />ज़रूरत के समय राहत।</> : <>Every resource.<br />Where it’s needed.<br />When it’s needed.</>}</h1>
          <p>{informational
            ? hi ? 'ReliefGrid स्थानीय राहत संगठनों के लिए एक समन्वय मंच है।' : 'ReliefGrid is a coordination platform for local relief organizations.'
            : hi ? 'राहत की ज़रूरत बताने, पास के केंद्र खोजने और स्थानीय राहत कार्यों में सहयोग करने की जगह।' : 'Request relief, find approved centres, or help local organizations get supplies to the people who need them.'}</p>
          <div className="field-home-actions">
            <button type="button" className="field-button field-primary" onClick={() => setPortal('citizen')}>{t(lang, 'requestAidCta')} <ArrowRight size={18} aria-hidden="true" /></button>
            <button type="button" className="field-button" onClick={() => setPortal('map')}><MapPin size={17} aria-hidden="true" /> {hi ? 'राहत केंद्र खोजें' : 'Find relief centres'}</button>
          </div>
        </section>
        <section className="field-availability" aria-labelledby="public-status">
          <div className="field-section-label"><MapPin size={17} aria-hidden="true" /> {hi ? 'सार्वजनिक राहत सेवाएँ' : 'Public relief services'}</div>
          <h2 id="public-status" aria-live="polite">{status}</h2>
          {active ? (
            <ul className="field-incident-list">
              {dataset.incidents.slice(0, 3).map((incident) => <li key={incident.incidentId}>{hi ? incident.titleHi : incident.title}</li>)}
            </ul>
          ) : (
            <p>{liveConnection?.reachable === false || !isOnline
              ? hi ? 'नवीनतम जानकारी के लिए कनेक्शन मिलने पर फिर देखें।' : 'Check back when your connection is available.'
              : hi ? 'स्वीकृत अभियान और सार्वजनिक राहत केंद्र उपलब्ध होने पर यहाँ दिखेंगे।' : 'Approved operations and public relief centres will appear here when published.'}</p>
          )}
          <button type="button" className="field-link" onClick={() => setPortal('map')}>{hi ? 'राहत केंद्र देखें' : 'View relief centres'} <ChevronRight size={16} aria-hidden="true" /></button>
        </section>
      </div>
      {import.meta.env.DEV && mode === 'simulation' && <dl className="field-inline-counts">
        <div><dd>{dataset.requirements.filter((item) => item.verificationStatus === 'verified').length}</dd><dt>{hi ? 'सत्यापित ज़रूरतें' : 'Verified requirements'}</dt></div>
        <div><dd>{dataset.consignments.length}</dd><dt>{hi ? 'खेप' : 'Consignments'}</dt></div>
        <div><dd>{metrics.discrepancyCount}</dd><dt>{t(lang, 'kpiDiscrepancies')}</dt></div>
      </dl>}
      <section className="field-help" aria-labelledby="help-heading">
        <h2 id="help-heading">{hi ? 'राहत कार्य में मदद करें' : 'Support the response'}</h2>
        <div className="field-help-links">
          {paths.map(({ to, Icon, name, detail }) => (
            <button key={to} type="button" onClick={() => setPortal(to)}>
              <Icon size={19} aria-hidden="true" /><span><strong>{name}</strong><small>{detail}</small></span><ChevronRight size={17} aria-hidden="true" />
            </button>
          ))}
        </div>
      </section>
      <details className="field-home-guidance">
        <summary><CircleHelp size={17} aria-hidden="true" /> {hi ? 'राहत अनुरोध कैसे काम करते हैं' : 'How assistance requests work'}</summary>
        <p>{t(lang, 'emergencyBody')}</p>
      </details>
    </div>
  );
}

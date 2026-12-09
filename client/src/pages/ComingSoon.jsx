import { Empty, PageHead } from '../components/ui.jsx';

export default function ComingSoon({ title, phase, icon, text }) {
  return (
    <>
      <PageHead title={title} />
      <Empty icon={icon} title={`Arrive en phase ${phase}`} text={text} />
    </>
  );
}

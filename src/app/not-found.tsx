import { Compass } from 'lucide-react';
import { SystemMessage } from '@/components/SystemMessage';

/**
 * Branded 404, as system-states-v3.html draws it: one line, one button. The ticker search is the bar's
 * own search, and the scan stays as a quiet link, so nothing a reader could do here before is lost. The
 * link names the scan as its tab and heading do (Today's scan).
 */
export default function NotFound() {
  return (
    <SystemMessage
      icon={Compass}
      title="That page does not exist"
      line="The link may be old."
      action={{ label: 'Back to Home', href: '/' }}
      link={{ label: "Open Today's scan", href: '/radar' }}
    />
  );
}

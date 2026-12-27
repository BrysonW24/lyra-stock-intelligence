import { CardLoading } from '@/components/transparency/CardRows';

/** The checks run as the page opens, so this stands in its place until they have (transparency-v3.html, picture 5). */
export default function Loading() {
  return <CardLoading title="All six measures" sub="Run as this page opened" backHref="/transparency/rules" />;
}

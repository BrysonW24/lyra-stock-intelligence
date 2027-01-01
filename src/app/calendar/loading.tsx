import { ExploreLoading, OUTLINE_ROW, OutlineCard, OutlineChips } from '@/components/explore/ExploreLoading';

/** The Calendar on its way (explore-calendar-v3.html): the chips, the week, then a card a day. */
export default function CalendarLoading() {
  return (
    <ExploreLoading followsText title="Calendar" sub="What is coming, by date">
      <OutlineChips widths={['14%', '26%', '24%', '24%']} />
      <OutlineCard lines={[[64, '100%']]} />
      <OutlineCard lines={[[20, '30%'], OUTLINE_ROW, OUTLINE_ROW]} />
      <OutlineCard lines={[[20, '30%'], OUTLINE_ROW]} />
    </ExploreLoading>
  );
}

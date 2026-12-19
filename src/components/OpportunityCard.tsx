import OpportunityMemoryCard from './OpportunityMemoryCard';
import { type Opportunity } from '../types';

interface OpportunityCardProps {
  opp: Opportunity;
  isSelected?: boolean;
  layout?: 'grid' | 'list';
  onClick?: (opp: Opportunity) => void;
  key?: any;
}

export default function OpportunityCard({
  opp,
  isSelected,
  layout = 'grid',
  onClick,
}: OpportunityCardProps) {
  return (
    <OpportunityMemoryCard
      opp={opp}
      isSelected={isSelected}
      layout={layout}
      onClick={onClick}
    />
  );
}

export type TicketStatus = 'OPEN' | 'ANSWERED' | 'CLOSED';

export interface TicketSummary {
  id: string;
  number: number;
  subject: string;
  status: TicketStatus;
  updatedAt: string;
  version: number;
  requester?: string;
  organization?: string;
}

export interface TicketList {
  items: TicketSummary[];
  hasMore: boolean;
}

export interface Ticket extends TicketSummary {
  messages: {
    id: string;
    fromSupport: boolean;
    body: string;
    createdAt: string;
  }[];
}

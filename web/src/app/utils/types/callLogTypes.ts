export interface CallLogEntry {
    id: number;
    callDate: string;
    client: string;
    clientFirstName?: string;
    clientLastName?: string;
    clientCompany: string;
    consultant_id: number;
    category: string;
    rating: string;
    /** `calls.satisfaction`, the model's 0-10 read on the customer. */
    satisfaction: number | null;
    /** `calls.duration`, in SECONDS — not minutes. Three screens printed it
     *  raw under a "(min)" heading before this said so. */
    time: number;
    context?: string;
    summary?: string;
    feedback?: string;
    tittle?: string;

    keyTopics?: string[]; 
    emotions?: string[];//
    sentiment?: string; 
    output?: string; 
    riskWords?: string[];
  }
  
  export type SortDirection = 'newest' | 'oldest';
  export type TimeSort = 'none' | 'longer' | 'shorter';
  
  export interface FilterOptions {
    companies: string[];
    categories: string[];
    ratings: string[];
  }
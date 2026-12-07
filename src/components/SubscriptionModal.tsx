import React from 'react';
import { AuthUser } from '../types';
import { AccountBillingModal } from './AccountBillingModal';

interface SubscriptionModalProps {
  user: AuthUser;
  initialTab?: 'plans' | 'team' | 'device' | 'invoices' | 'notifications';
  reasonMessage?: string | null;
  onActivated: (user: AuthUser) => void;
  onClose: () => void;
}

export const SubscriptionModal: React.FC<SubscriptionModalProps> = ({
  user,
  initialTab = 'plans',
  reasonMessage,
  onActivated,
  onClose,
}) => {
  return (
    <AccountBillingModal
      user={user}
      initialTab={initialTab}
      reasonMessage={reasonMessage}
      onUserUpdated={onActivated}
      onClose={onClose}
    />
  );
};

import type { Backdrop } from '../../../backdrop';
import type { Template } from '../template';
import { airport } from './airport';
import { canyon } from './canyon';
import { cityRiver } from './city-river';
import { cityRoad } from './city-road';
import { forestRiver } from './forest-river';
import { shippingChannel } from './shipping-channel';

export const TEMPLATES: Readonly<Record<Backdrop, Template>> = {
  forestRiver,
  cityRiver,
  cityRoad,
  shippingChannel,
  canyon,
  airport,
};

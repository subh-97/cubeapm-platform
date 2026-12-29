import { createContext, useContext } from 'react'

// The page being drawn, for the parts that place themselves on it:
// `{ boxes, state, screen, mobile, … }` (ShopScreen). Kept apart from the
// components so their files export nothing else.
export const ShopPage = createContext(null)
export const useShopPage = () => useContext(ShopPage)

use serde::{Deserialize, Serialize};
use std::{
    ops::{Deref, DerefMut},
    sync::Arc,
};
/// A record shared between copies of the board until one of them changes it. Every action works on
/// a copy, so copying and comparing must not cost more as trips pile up.
pub struct Row<T>(Arc<T>);
impl<T> Clone for Row<T> {
    fn clone(&self) -> Self {
        Self(self.0.clone())
    }
}
impl<T: Default> Default for Row<T> {
    fn default() -> Self {
        T::default().into()
    }
}
impl<T> From<T> for Row<T> {
    fn from(v: T) -> Self {
        Self(Arc::new(v))
    }
}
impl<T> Deref for Row<T> {
    type Target = T;
    fn deref(&self) -> &T {
        &self.0
    }
}
impl<T: Clone> DerefMut for Row<T> {
    fn deref_mut(&mut self) -> &mut T {
        Arc::make_mut(&mut self.0)
    }
}
impl<T: PartialEq> PartialEq for Row<T> {
    fn eq(&self, other: &Self) -> bool {
        Arc::ptr_eq(&self.0, &other.0) || self.0 == other.0
    }
}
impl<T: Serialize> Serialize for Row<T> {
    fn serialize<S: serde::Serializer>(&self, s: S) -> Result<S::Ok, S::Error> {
        self.0.serialize(s)
    }
}
impl<'de, T: Deserialize<'de>> Deserialize<'de> for Row<T> {
    fn deserialize<D: serde::Deserializer<'de>>(d: D) -> Result<Self, D::Error> {
        T::deserialize(d).map(Self::from)
    }
}
/// Rows in blocks of 256, only ever added at the end. A copy of the board shares every block nobody
/// changed, so an action costs the same after a year of trips as on the first day.
#[derive(Clone, Serialize, Deserialize)]
#[serde(from = "Vec<Row<T>>", into = "Vec<Row<T>>")]
#[serde(bound(
    serialize = "T: Clone + Serialize",
    deserialize = "T: Deserialize<'de>"
))]
pub struct List<T>(Vec<Arc<Vec<Row<T>>>>);
const BLOCK: usize = 256;
impl<T> List<T> {
    pub fn len(&self) -> usize {
        self.0
            .last()
            .map_or(0, |last| (self.0.len() - 1) * BLOCK + last.len())
    }
    pub fn is_empty(&self) -> bool {
        self.0.is_empty()
    }
    pub fn get(&self, i: usize) -> Option<&Row<T>> {
        self.0.get(i / BLOCK)?.get(i % BLOCK)
    }
    pub fn last(&self) -> Option<&Row<T>> {
        self.0.last()?.last()
    }
    pub fn iter(&self) -> impl DoubleEndedIterator<Item = &Row<T>> {
        self.0.iter().flat_map(|b| b.iter())
    }
    /// Copies every block it passes, so use it only for changes to many rows
    pub fn iter_mut(&mut self) -> impl Iterator<Item = &mut Row<T>> {
        self.0.iter_mut().flat_map(|b| Arc::make_mut(b).iter_mut())
    }
    pub fn push(&mut self, row: impl Into<Row<T>>) {
        if self.len() % BLOCK == 0 {
            self.0.push(Arc::new(Vec::with_capacity(BLOCK)))
        }
        Arc::make_mut(self.0.last_mut().unwrap()).push(row.into())
    }
}
impl<T: PartialEq> List<T> {
    /// What each new or different row was, and what it is now
    pub fn changed<'a>(
        &'a self,
        old: &'a Self,
    ) -> impl Iterator<Item = (Option<&'a Row<T>>, &'a Row<T>)> {
        let blocks = self.0.iter().enumerate();
        blocks
            .filter(|(n, b)| !old.0.get(*n).is_some_and(|o| Arc::ptr_eq(o, b)))
            .flat_map(move |(n, b)| {
                let rows = b.iter().enumerate();
                rows.map(move |(i, r)| (old.get(n * BLOCK + i), r))
            })
            .filter(|(before, r)| *before != Some(*r))
    }
}
impl<T: PartialEq> PartialEq for List<T> {
    fn eq(&self, other: &Self) -> bool {
        self.len() == other.len() && self.changed(other).next().is_none()
    }
}
impl<T> Default for List<T> {
    fn default() -> Self {
        Self(vec![])
    }
}
impl<T> std::ops::Index<usize> for List<T> {
    type Output = Row<T>;
    fn index(&self, i: usize) -> &Row<T> {
        &self.0[i / BLOCK][i % BLOCK]
    }
}
impl<T> std::ops::IndexMut<usize> for List<T> {
    fn index_mut(&mut self, i: usize) -> &mut Row<T> {
        &mut Arc::make_mut(&mut self.0[i / BLOCK])[i % BLOCK]
    }
}
impl<T> From<Vec<Row<T>>> for List<T> {
    fn from(rows: Vec<Row<T>>) -> Self {
        let mut list = Self::default();
        rows.into_iter().for_each(|r| list.push(r));
        list
    }
}
impl<T> From<List<T>> for Vec<Row<T>> {
    fn from(list: List<T>) -> Self {
        list.iter().cloned().collect()
    }
}
#[test]
fn a_change_stays_in_its_own_copy() {
    let mut a = Row::from(vec![1]);
    let b = a.clone();
    assert!(a == b && Arc::ptr_eq(&a.0, &b.0));
    a.push(2);
    assert!(a != b && *b == [1]);
}
#[test]
fn a_list_shares_the_blocks_nobody_changed() {
    let mut a = List::default();
    (0..600).for_each(|n| a.push(n));
    let b = a.clone();
    assert!(a == b && a.len() == 600 && a.iter().rev().next() == a.get(599));
    *a[300] = 7;
    a.push(600);
    let changes: Vec<_> = a.changed(&b).map(|(o, n)| (o.map(|x| **x), **n)).collect();
    assert_eq!(changes, [(Some(300), 7), (None, 600)]);
    assert!(a != b && *b[300] == 300 && b.len() == 600 && *a[600] == 600);
    assert!(Arc::ptr_eq(&a.0[0], &b.0[0]) && !Arc::ptr_eq(&a.0[1], &b.0[1]));
}
